import { createHash } from "node:crypto";
import { GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { bucket, bucketConfigured } from "@/lib/bucket";
import { imageTypeFromBytes } from "@/lib/media-upload";
import { DomainError, runUnit, type ActorContext, type UnitOptions } from "@/modules/shared/application/actor";
import { ensureConsentSchema } from "./schema";
import { CONSENT_KINDS, CONSENT_KIND_LABELS, DEFAULT_CONSENT_TEMPLATES, type ConsentTemplateInput } from "./templates";

type Row = Record<string, unknown>;
export type ConsentKindValue = typeof CONSENT_KINDS[number];
export const consentKind = z.enum(CONSENT_KINDS);
const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : new Date(String(v)).toISOString());

/** Le firme stanno fuori dal prefisso dei media pubblici del profilo: mai servite da /api/media o /api/postazioni/media. */
export const consentPrefix = (businessId: string) => `consents/${businessId}/`;
export const SIGNATURE_MAX_BYTES = 512 * 1024;

export type ConsentTemplate = ConsentTemplateInput & { id: string; kind: ConsentKindValue; version: number; createdAt: string };

function toTemplate(r: Row): ConsentTemplate {
  return { id: String(r.id), kind: r.kind as ConsentKindValue, version: Number(r.version), title: String(r.title), body: String(r.body), questions: (r.questions as string[]) ?? [], privacyNotice: String(r.privacy_notice), createdAt: iso(r.created_at) };
}

/** Ultima versione di ogni modello; alla prima lettura crea la versione 1 dai predefiniti. */
export async function consentTemplates(businessId: string): Promise<ConsentTemplate[]> {
  await ensureConsentSchema();
  for (const kind of CONSENT_KINDS) {
    const d = DEFAULT_CONSENT_TEMPLATES[kind];
    await db.execute(sql`insert into consent_templates(business_id,kind,version,title,body,questions,privacy_notice,created_by)
      select ${businessId},${kind},1,${d.title},${d.body},${JSON.stringify(d.questions)}::jsonb,${d.privacyNotice},'Predefinito'
      where not exists (select 1 from consent_templates where business_id=${businessId} and kind=${kind}) on conflict do nothing`);
  }
  const rows = (await db.execute(sql`select distinct on (kind) * from consent_templates where business_id=${businessId} order by kind, version desc`)).rows as Row[];
  return rows.map(toTemplate);
}

export const templateInput = z.object({
  title: z.string().trim().min(3).max(160), body: z.string().trim().min(20).max(20000),
  questions: z.array(z.string().trim().min(3).max(300)).max(30), privacyNotice: z.string().trim().min(20).max(8000),
});

/** Ogni salvataggio crea una nuova versione: le firme già raccolte restano legate alla versione firmata. */
export async function saveConsentTemplate(actor: ActorContext, kind: ConsentKindValue, input: ConsentTemplateInput, options?: UnitOptions) {
  await consentTemplates(actor.businessId);
  const data = templateInput.parse(input);
  return runUnit(options, async tx => {
    const [row] = (await tx.execute(sql`insert into consent_templates(business_id,kind,version,title,body,questions,privacy_notice,created_by)
      values(${actor.businessId},${kind},(select coalesce(max(version),0)+1 from consent_templates where business_id=${actor.businessId} and kind=${kind}),${data.title},${data.body},${JSON.stringify(data.questions)}::jsonb,${data.privacyNotice},${actor.actorLabel}) returning *`)).rows as Row[];
    return toTemplate(row);
  });
}

export const signInput = z.object({
  recordId: z.string().uuid(), customerId: z.string().uuid(), appointmentId: z.string().uuid().nullish(),
  templateId: z.string().uuid(), templateVersion: z.coerce.number().int().min(1),
  answers: z.array(z.object({ question: z.string().max(300), answer: z.boolean(), note: z.string().max(300).nullish() })).max(30).default([]),
  signerName: z.string().trim().min(2).max(120), guardianName: z.string().trim().max(120).nullish(), minor: z.boolean().default(false),
  signaturePng: z.string().min(20).max(Math.ceil(SIGNATURE_MAX_BYTES * 4 / 3) + 8), signedAt: z.string().datetime({ offset: true }).optional(),
});
export type SignInput = z.input<typeof signInput>;

export type SignatureStore = (key: string, png: Buffer) => Promise<void>;
export const s3SignatureStore: SignatureStore = async (key, png) => {
  if (!bucketConfigured()) throw new DomainError("Archivio documenti non configurato sul server: impossibile salvare la firma.");
  const { client, bucketName } = bucket();
  await client.send(new PutObjectCommand({ Bucket: bucketName, Key: key, Body: png, ContentType: "image/png" }));
};

/** Decodifica e valida la firma: PNG reale (magic number), non vuota, entro SIGNATURE_MAX_BYTES. */
export function decodeSignature(base64: string) {
  const png = Buffer.from(base64.replace(/^data:image\/png;base64,/, ""), "base64");
  if (png.length < 67 || png.length > SIGNATURE_MAX_BYTES || imageTypeFromBytes(png) !== "image/png") throw new DomainError("Firma non valida: serve un'immagine PNG fino a 512 KB.");
  return png;
}

/**
 * Registra un consenso firmato. Idempotente sull'id (rinvio dalla coda della postazione).
 * Il testo del modello viene copiato nella registrazione: la firma resta legata a ciò che è stato letto.
 */
export async function signConsent(actor: ActorContext, raw: SignInput, options: UnitOptions & { deviceId?: string | null; store?: SignatureStore } = {}) {
  await ensureConsentSchema();
  const input = signInput.parse(raw);
  if (input.minor && !input.guardianName) throw new DomainError("Cliente minorenne: serve il nome del genitore o tutore che firma.");
  const png = decodeSignature(input.signaturePng);
  return runUnit(options, async tx => {
    const [existing] = (await tx.execute(sql`select id, business_id from consent_records where id=${input.recordId}`)).rows as Row[];
    if (existing) { if (existing.business_id !== actor.businessId) throw new DomainError("Consenso non valido."); return { recordId: input.recordId, duplicate: true }; }
    const [template] = (await tx.execute(sql`select * from consent_templates where id=${input.templateId} and business_id=${actor.businessId} and version=${input.templateVersion}`)).rows as Row[];
    if (!template) throw new DomainError("Modello di consenso non trovato: sincronizza la postazione.");
    const [customer] = (await tx.execute(sql`select id, name from customer_relations where id=${input.customerId} and business_id=${actor.businessId}`)).rows as Row[];
    if (!customer) throw new DomainError("Cliente non trovato.");
    if (input.appointmentId) {
      const [appt] = (await tx.execute(sql`select id from appointments where id=${input.appointmentId} and business_id=${actor.businessId} and customer_relation_id=${input.customerId}`)).rows;
      if (!appt) throw new DomainError("Appuntamento non trovato per questo cliente.");
    }
    const key = `${consentPrefix(actor.businessId)}${input.recordId}.png`;
    await (options.store ?? s3SignatureStore)(key, png);
    const signedAt = input.signedAt ? new Date(input.signedAt) : new Date();
    await tx.execute(sql`insert into consent_records(id,business_id,customer_relation_id,customer_name,appointment_id,template_id,kind,template_version,title,body,answers,privacy_notice,signer_name,guardian_name,signature_key,signature_sha256,signed_at,recorded_by,device_id)
      values(${input.recordId},${actor.businessId},${input.customerId},${String(customer.name)},${input.appointmentId ?? null},${input.templateId},${String(template.kind)},${input.templateVersion},${String(template.title)},${String(template.body)},${JSON.stringify(input.answers)}::jsonb,${String(template.privacy_notice)},${input.signerName},${input.minor ? input.guardianName ?? null : null},${key},${createHash("sha256").update(png).digest("hex")},${signedAt},${actor.actorLabel},${options.deviceId ?? null})`);
    return { recordId: input.recordId, duplicate: false };
  });
}

export type ConsentRecord = { id: string; customerId: string; customerName: string; appointmentId: string | null; kind: ConsentKindValue; kindLabel: string; templateVersion: number; title: string; body: string; answers: { question: string; answer: boolean; note?: string | null }[]; privacyNotice: string; signerName: string; guardianName: string | null; signatureKey: string; signatureSha256: string; signedAt: string; recordedBy: string };
function toRecord(r: Row): ConsentRecord {
  const kind = r.kind as ConsentKindValue;
  return { id: String(r.id), customerId: String(r.customer_relation_id), customerName: String(r.customer_name), appointmentId: (r.appointment_id as string | null) ?? null, kind, kindLabel: CONSENT_KIND_LABELS[kind] ?? kind, templateVersion: Number(r.template_version), title: String(r.title), body: String(r.body), answers: (r.answers as ConsentRecord["answers"]) ?? [], privacyNotice: String(r.privacy_notice), signerName: String(r.signer_name), guardianName: (r.guardian_name as string | null) ?? null, signatureKey: String(r.signature_key), signatureSha256: String(r.signature_sha256), signedAt: iso(r.signed_at), recordedBy: String(r.recorded_by) };
}

export async function listConsents(businessId: string, filter: { customerId?: string; limit?: number } = {}) {
  await ensureConsentSchema();
  const rows = (await db.execute(sql`select * from consent_records where business_id=${businessId} ${filter.customerId ? sql`and customer_relation_id=${filter.customerId}` : sql``} order by signed_at desc limit ${Math.min(filter.limit ?? 200, 500)}`)).rows as Row[];
  return rows.map(toRecord);
}

export async function getConsent(businessId: string, recordId: string) {
  await ensureConsentSchema();
  const [row] = (await db.execute(sql`select * from consent_records where business_id=${businessId} and id=${recordId}`)).rows as Row[];
  return row ? toRecord(row) : null;
}

/** URL firmato di breve durata (10 minuti) per l'immagine della firma; solo chiavi dell'attività. */
export async function signatureUrl(businessId: string, key: string) {
  if (!key.startsWith(consentPrefix(businessId)) || key.includes("..") || !bucketConfigured()) return null;
  const { client, bucketName } = bucket();
  return getSignedUrl(client, new GetObjectCommand({ Bucket: bucketName, Key: key }), { expiresIn: 600 });
}

/** Servizi per cui serve il consenso firmato prima dell'esecuzione. */
export async function setServiceConsent(businessId: string, serviceId: string, kind: ConsentKindValue | null) {
  await ensureConsentSchema();
  await db.execute(sql`update services set requires_consent=${kind !== null}, consent_kind=${kind}, updated_at=now() where id=${serviceId} and business_id=${businessId}`);
}

/** Documento HTML stampabile (Stampa → Salva come PDF) del consenso firmato. */
export function consentHtml(input: { businessName: string; record: ConsentRecord; signatureSrc: string | null }) {
  const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
  const r = input.record;
  const when = new Date(r.signedAt).toLocaleString("it-IT", { timeZone: "Europe/Rome" });
  const answers = r.answers.length ? `<h2>Questionario sullo stato di salute</h2><table>${r.answers.map(a => `<tr><td>${esc(a.question)}</td><td class="a">${a.answer ? "Sì" : "No"}${a.note ? ` · ${esc(a.note)}` : ""}</td></tr>`).join("")}</table>` : "";
  return `<!doctype html><html lang="it"><head><meta charset="utf-8"><title>${esc(r.title)} · ${esc(r.customerName)}</title><style>body{font-family:sans-serif;margin:24px;color:#222;font-size:13px;line-height:1.45}h1{font-size:19px;margin:0 0 4px}h2{font-size:14px;border-bottom:1px solid #999;margin:16px 0 6px}table{width:100%;border-collapse:collapse}td{padding:4px;border-bottom:1px solid #eee;vertical-align:top}td.a{width:120px;font-weight:bold}.m{color:#666}.sig{border:1px solid #ccc;max-width:360px;max-height:160px}.p{font-size:11px;color:#555}</style></head><body>
<h1>${esc(r.title)}</h1><p class="m">${esc(input.businessName)} · Modello versione ${r.templateVersion}</p>
<p><strong>Cliente:</strong> ${esc(r.customerName)}<br><strong>Firmato da:</strong> ${esc(r.signerName)}${r.guardianName ? `<br><strong>Genitore/tutore:</strong> ${esc(r.guardianName)}` : ""}</p>
<h2>Dichiarazioni</h2>${r.body.split(/\n{2,}/).map(p => `<p>${esc(p)}</p>`).join("")}${answers}
<h2>Firma</h2>${input.signatureSrc ? `<img class="sig" alt="Firma" src="${esc(input.signatureSrc)}">` : `<p class="m">Immagine della firma non disponibile.</p>`}
<p class="m">Firmato il ${esc(when)} · registrato da ${esc(r.recordedBy)}<br>Impronta SHA-256 della firma: <code>${esc(r.signatureSha256)}</code> · ID ${esc(r.id)}</p>
<h2>Informativa privacy</h2><p class="p">${esc(r.privacyNotice)}</p></body></html>`;
}
