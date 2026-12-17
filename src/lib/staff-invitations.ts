import { createHash, randomBytes } from "node:crypto";
import { and, eq, ne } from "drizzle-orm";
import { db } from "@/db/client";
import { staffInvitations } from "@/db/schema/staff-invitations";
import { sendBusinessWhatsApp } from "@/lib/whatsapp-notifications";

const invitationLifetimeMs = 7 * 24 * 60 * 60 * 1000;

export function hashStaffInvitationToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function isStaffEmailConfigured() {
  return Boolean(process.env.RESEND_API_KEY && process.env.RESEND_FROM_EMAIL);
}

function escapeHtml(value: string) {
  return value.replace(
    /[&<>"']/g,
    (character) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;",
      })[character] ?? character,
  );
}

async function deliverInvitationEmail({
  email,
  businessName,
  invitationUrl,
  idempotencyKey,
}: {
  email: string;
  businessName: string;
  invitationUrl: string;
  idempotencyKey: string;
}) {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM_EMAIL;
  if (!apiKey || !from)
    return { sent: false, error: "Servizio email non configurato su Railway." };

  try {
    const safeBusinessName = escapeHtml(businessName);
    const safeUrl = escapeHtml(invitationUrl);
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey,
        "User-Agent": "Alpha-Prenota/1.0",
      },
      body: JSON.stringify({
        from,
        to: [email],
        subject: `Invito allo staff di ${businessName}`,
        html: `<div style="font-family:Arial,sans-serif;line-height:1.6;color:#201c1a"><h1>Sei stato invitato nello staff</h1><p><strong>${safeBusinessName}</strong> ti ha invitato ad accedere al gestionale.</p><p><a href="${safeUrl}" style="display:inline-block;padding:12px 18px;border-radius:10px;background:#6f5145;color:#fff;text-decoration:none;font-weight:700">Completa la registrazione</a></p><p>Il link è personale, utilizzabile una sola volta e scade tra 7 giorni.</p></div>`,
        text: `${businessName} ti ha invitato ad accedere al gestionale Alpha Prenota. Completa la registrazione: ${invitationUrl}\n\nIl link scade tra 7 giorni.`,
      }),
    });
    if (response.ok) return { sent: true, error: null };
    const details = (await response.text()).slice(0, 300);
    return {
      sent: false,
      error: `Invio email non riuscito (${response.status}): ${details}`,
    };
  } catch (error) {
    return {
      sent: false,
      error:
        error instanceof Error
          ? error.message.slice(0, 300)
          : "Invio email non riuscito.",
    };
  }
}

export async function issueStaffInvitation({
  businessId,
  businessName,
  staffId,
  email,
  createdBy,
}: {
  businessId: string;
  businessName: string;
  staffId: string;
  email: string;
  createdBy: string;
}) {
  const normalizedEmail = email.trim().toLowerCase();
  const token = randomBytes(32).toString("base64url");
  const tokenHash = hashStaffInvitationToken(token);
  const expiresAt = new Date(Date.now() + invitationLifetimeMs);
  await db
    .delete(staffInvitations)
    .where(
      and(
        eq(staffInvitations.businessId, businessId),
        eq(staffInvitations.email, normalizedEmail),
        ne(staffInvitations.staffId, staffId),
      ),
    );
  const [existing] = await db
    .select({ id: staffInvitations.id })
    .from(staffInvitations)
    .where(
      and(
        eq(staffInvitations.businessId, businessId),
        eq(staffInvitations.email, normalizedEmail),
      ),
    )
    .limit(1);
  let invitation: { id: string } | undefined;
  if (existing) {
    [invitation] = await db
      .update(staffInvitations)
      .set({
        staffId,
        email: normalizedEmail,
        tokenHash,
        expiresAt,
        sentAt: null,
        acceptedAt: null,
        lastError: null,
        createdBy,
        updatedAt: new Date(),
      })
      .where(eq(staffInvitations.id, existing.id))
      .returning({ id: staffInvitations.id });
  } else {
    [invitation] = await db
      .insert(staffInvitations)
      .values({
        businessId,
        staffId,
        email: normalizedEmail,
        tokenHash,
        expiresAt,
        createdBy,
      })
      .returning({ id: staffInvitations.id });
  }

  const baseUrl = (
    process.env.BETTER_AUTH_URL ??
    process.env.APP_URL ??
    "http://localhost:3000"
  ).replace(/\/$/, "");
  const invitationUrl = `${baseUrl}/staff-invite/${token}`;
  const delivery = await deliverInvitationEmail({
    email: normalizedEmail,
    businessName,
    invitationUrl,
    idempotencyKey: `staff-invite-${invitation.id}-${tokenHash.slice(0, 12)}`,
  });
  await db
    .update(staffInvitations)
    .set({
      sentAt: delivery.sent ? new Date() : null,
      lastError: delivery.error,
      updatedAt: new Date(),
    })
    .where(eq(staffInvitations.id, invitation.id));
  return { ...delivery, invitationUrl };
}

export async function sendBookingConfirmation({
  businessId,
  email,
  businessName,
  serviceName,
  startsAt,
  timezone,
  address,
  phone,
}: {
  businessId: string;
  email: string;
  businessName: string;
  serviceName: string;
  startsAt: Date;
  timezone: string;
  address?: string | null;
  phone?: string | null;
}) {
  const apiKey = process.env.RESEND_API_KEY,
    from = process.env.RESEND_FROM_EMAIL;
  const when = startsAt.toLocaleString("it-IT", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: timezone,
  });
  const contacts = [address, phone].filter(Boolean).join(" · ");
  await sendBusinessWhatsApp({ businessId, kind: "CONFIRMATION", email, parameters: [businessName, serviceName, when] });
  if (!apiKey || !from || !email) return;
  await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from,
      to: [email],
      subject: `Conferma prenotazione · ${businessName}`,
      html: `<p>La tua prenotazione è confermata.</p><p><strong>${businessName}</strong><br/>${serviceName}<br/>${when}</p>${contacts ? `<p><strong>Contatti attività</strong><br/>${escapeHtml(contacts)}</p>` : ""}`,
    }),
  });
}
export async function sendAbsenceConflictNotification({
  businessId,
  email,
  businessName,
  serviceName,
  startsAt,
  timezone,
  appointmentId,
}: {
  businessId: string;
  email: string;
  businessName: string;
  serviceName: string;
  startsAt: Date;
  timezone: string;
  appointmentId: string;
}) {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM_EMAIL;
  const when = startsAt.toLocaleString("it-IT", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: timezone,
  });
  const whatsappSent = await sendBusinessWhatsApp({ businessId, kind: "ABSENCE", email, parameters: [businessName, serviceName, when] });
  if (!apiKey || !from || !email) return whatsappSent;
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "Idempotency-Key": `absence-conflict-${appointmentId}-${startsAt.getTime()}`,
    },
    body: JSON.stringify({
      from,
      to: [email],
      subject: `Aggiornamento prenotazione · ${businessName}`,
      html: `<p>È sopraggiunta un’indisponibilità dell’operatore per la tua prenotazione.</p><p><strong>${escapeHtml(businessName)}</strong><br/>${escapeHtml(serviceName)}<br/>${escapeHtml(when)}</p><p>Il salone ti contatterà per concordare un nuovo orario. La prenotazione non è stata cancellata automaticamente.</p>`,
      text: `È sopraggiunta un’indisponibilità dell’operatore per ${serviceName} presso ${businessName}, previsto ${when}. Il salone ti contatterà per concordare un nuovo orario. La prenotazione non è stata cancellata automaticamente.`,
    }),
  });
  return response.ok || whatsappSent;
}
export async function sendRescheduleApprovalEmail({
  businessId,
  email,
  businessName,
  serviceName,
  startsAt,
  timezone,
  token,
}: {
  businessId: string;
  email: string;
  businessName: string;
  serviceName: string;
  startsAt: Date;
  timezone: string;
  token: string;
}) {
  const apiKey = process.env.RESEND_API_KEY,
    from = process.env.RESEND_FROM_EMAIL;
  const base = (
    process.env.BETTER_AUTH_URL ??
    process.env.APP_URL ??
    "http://localhost:3000"
  ).replace(/\/$/, "");
  const url = `${base}/reschedule-request/${token}`,
    when = startsAt.toLocaleString("it-IT", {
      dateStyle: "long",
      timeStyle: "short",
      timeZone: timezone,
    });
  const whatsappSent = await sendBusinessWhatsApp({ businessId, kind: "RESCHEDULE", email, parameters: [businessName, serviceName, when, url] });
  if (!apiKey || !from || !email) return whatsappSent;
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "Idempotency-Key": `reschedule-${token.slice(0, 16)}`,
    },
    body: JSON.stringify({
      from,
      to: [email],
      subject: `Richiesta modifica appuntamento · ${businessName}`,
      html: `<p>${escapeHtml(businessName)} propone di spostare <strong>${escapeHtml(serviceName)}</strong> al ${escapeHtml(when)}.</p><p><a href="${escapeHtml(url)}">Accetta o rifiuta la proposta</a></p><p>L’appuntamento attuale resta invariato finché non accetti.</p>`,
      text: `${businessName} propone di spostare ${serviceName} al ${when}. Accetta o rifiuta: ${url}. L’appuntamento attuale resta invariato finché non accetti.`,
    }),
  });
  return response.ok || whatsappSent;
}

export async function sendPromotionEmail({
  businessId,
  email,
  businessName,
  serviceName,
  discountPercent,
  startsAt,
  endsAt,
  timezone,
  promotionId,
}: {
  businessId: string;
  email: string;
  businessName: string;
  serviceName: string;
  discountPercent: number;
  startsAt: Date;
  endsAt: Date;
  timezone: string;
  promotionId: string;
}) {
  const apiKey = process.env.RESEND_API_KEY,
    from = process.env.RESEND_FROM_EMAIL;
  const start = startsAt.toLocaleString("it-IT", {
      dateStyle: "long",
      timeStyle: "short",
      timeZone: timezone,
    }),
    end = endsAt.toLocaleString("it-IT", {
      dateStyle: "long",
      timeStyle: "short",
      timeZone: timezone,
    });
  const whatsappSent = await sendBusinessWhatsApp({ businessId, kind: "PROMOTION", email, parameters: [businessName, serviceName, `${discountPercent}%`, `${start} – ${end}`] });
  if (!apiKey || !from) return whatsappSent ? { sent: true, error: null } : { sent: false, error: "Email e WhatsApp non disponibili per questo cliente." };
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": `promotion-${promotionId}-${createHash("sha256").update(email).digest("hex").slice(0, 16)}`,
      },
      body: JSON.stringify({
        from,
        to: [email],
        subject: `${discountPercent}% di sconto su ${serviceName} · ${businessName}`,
        html: `<div style="font-family:Arial,sans-serif;line-height:1.6;color:#201c1a"><h1>Una promozione per te</h1><p><strong>${escapeHtml(businessName)}</strong> ti offre il <strong>${discountPercent}% di sconto</strong> su ${escapeHtml(serviceName)}.</p><p>Valida dal ${escapeHtml(start)} al ${escapeHtml(end)}.</p></div>`,
        text: `${businessName}: ${discountPercent}% di sconto su ${serviceName}. Valida dal ${start} al ${end}.`,
      }),
    });
    return response.ok || whatsappSent
      ? { sent: true, error: null }
      : { sent: false, error: `Invio non riuscito (${response.status})` };
  } catch (error) {
    return {
      sent: whatsappSent,
      error: whatsappSent ? null : error instanceof Error ? error.message : "Invio non riuscito.",
    };
  }
}

export async function sendWaitlistOfferEmail({businessId,email,phone,customerName,businessName,serviceName,startsAt,timezone,token,expiresAt}:{businessId:string;email:string;phone?:string|null;customerName?:string|null;businessName:string;serviceName:string;startsAt:Date;timezone:string;token:string;expiresAt:Date}){
  const apiKey=process.env.RESEND_API_KEY,from=process.env.RESEND_FROM_EMAIL;const base=(process.env.BETTER_AUTH_URL??process.env.APP_URL??"http://localhost:3000").replace(/\/$/,"");const url=`${base}/waitlist-confirm/${token}`,when=startsAt.toLocaleString("it-IT",{dateStyle:"long",timeStyle:"short",timeZone:timezone}),expiry=expiresAt.toLocaleString("it-IT",{dateStyle:"short",timeStyle:"short",timeZone:timezone});const whatsappSent=await sendBusinessWhatsApp({businessId,kind:"WAITLIST",email,phone,customerName,parameters:[businessName,serviceName,when,url]});if(!apiKey||!from)return whatsappSent;const response=await fetch("https://api.resend.com/emails",{method:"POST",headers:{Authorization:`Bearer ${apiKey}`,"Content-Type":"application/json","Idempotency-Key":`waitlist-${token.slice(0,16)}`},body:JSON.stringify({from,to:[email],subject:`Si è liberato un posto · ${businessName}`,html:`<div style="font-family:Arial,sans-serif;line-height:1.6"><h1>Si è liberato un posto</h1><p><strong>${escapeHtml(serviceName)}</strong> presso ${escapeHtml(businessName)}<br/>${escapeHtml(when)}</p><p><a href="${escapeHtml(url)}" style="display:inline-block;padding:12px 18px;border-radius:10px;background:#6f5145;color:#fff;text-decoration:none;font-weight:700">Conferma il posto</a></p><p>L’offerta scade il ${escapeHtml(expiry)}. Dopo la scadenza il posto passerà alla persona successiva.</p></div>`,text:`Si è liberato un posto per ${serviceName} presso ${businessName}, ${when}. Conferma entro ${expiry}: ${url}`})});return response.ok||whatsappSent;
}
