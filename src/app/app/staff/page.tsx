import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { serviceCategories, services, staffAbsences, staffInvitations, staffMembers, staffServices, workingHours } from "@/db/schema";
import { requireBusinessContext } from "@/lib/business-context";
import { isStaffEmailConfigured } from "@/lib/staff-invitations";
import { formatMinutes } from "@/modules/availability/domain/time-slots";
import { AppNav } from "../app-nav";
import { ConfirmSubmitButton } from "../confirm-submit-button";
import { AbsenceForm } from "./absence-form";
import { WorkingDayForm } from "./working-day-form";
import { addAbsence, assignCategory, assignService, createOwnerStaffProfile, createStaffMember, deleteStaffMember, deleteWorkingHours, inviteStaffMember, removeAssignedService, revokeStaffAccess, saveWorkingDayState, updateStaffMember, updateWorkingHours } from "./actions";

const weekdays = ["Lunedì", "Martedì", "Mercoledì", "Giovedì", "Venerdì", "Sabato", "Domenica"];
const weekdayValues = [1, 2, 3, 4, 5, 6, 0];

export default async function StaffPage({ searchParams }: { searchParams: Promise<{ invito?: string; inviato?: string; errore?: string }> }) {
  const inviteParams = await searchParams;
  const context = await requireBusinessContext();
  if (context.role === "STAFF") {
    const [ownProfile] = await db.select({ id: staffMembers.id, name: staffMembers.name }).from(staffMembers)
      .where(and(eq(staffMembers.businessId, context.businessId), eq(staffMembers.userId, context.user.id), eq(staffMembers.active, true))).limit(1);
    const ownAbsences = ownProfile ? await db.select().from(staffAbsences)
      .where(and(eq(staffAbsences.businessId, context.businessId), eq(staffAbsences.staffId, ownProfile.id))).orderBy(asc(staffAbsences.startsAt)) : [];
    return <main className="dashboard-shell"><AppNav businessName={context.businessName} role={context.role} staffAccess/>
      <div className="page-heading"><div><p className="eyebrow">Disponibilità personale</p><h1>Le mie assenze</h1></div><p className="muted">Registra una fascia in cui non sarai disponibile per le prenotazioni.</p></div>
      {ownProfile ? <section className="management-grid"><article className="panel"><h2>Registra assenza</h2><AbsenceForm action={addAbsence} ownName={ownProfile.name}/></article><article className="panel"><h2>Assenze registrate</h2>{ownAbsences.length ? <div className="data-list">{ownAbsences.map(absence => <div className="data-row" key={absence.id}><div><strong>{absence.startsAt.toLocaleString("it-IT", { timeZone: context.timezone })}</strong><p className="muted">fino al {absence.endsAt.toLocaleString("it-IT", { timeZone: context.timezone })}</p>{absence.reason ? <p>{absence.reason}</p> : null}</div></div>)}</div> : <p className="muted">Nessuna assenza registrata.</p>}</article></section> : <div className="empty-state">Il tuo account non è collegato a un profilo operatore. Chiedi al titolare di completare il collegamento.</div>}
    </main>;
  }
  const staffRows = await db.select({
    id: staffMembers.id,
    businessId: staffMembers.businessId,
    locationId: staffMembers.locationId,
    name: staffMembers.name,
    title: staffMembers.title,
    imageUrl: staffMembers.imageUrl,
    active: staffMembers.active,
    createdAt: staffMembers.createdAt,
    updatedAt: staffMembers.updatedAt,
    userId: staffMembers.userId,
  }).from(staffMembers)
    .where(and(eq(staffMembers.businessId, context.businessId), eq(staffMembers.active, true))).orderBy(asc(staffMembers.name));
  const staff = staffRows;
  const ownerIsOperator = staff.some((member) => member.userId === context.user.id);
  const emailConfigured = isStaffEmailConfigured();
  const catalog = await db.select({ id: services.id, name: services.name }).from(services)
    .where(and(eq(services.businessId, context.businessId), eq(services.active, true))).orderBy(asc(services.name));
  const categories = await db.select({ id: serviceCategories.id, name: serviceCategories.name }).from(serviceCategories)
    .where(and(eq(serviceCategories.businessId, context.businessId), eq(serviceCategories.active, true))).orderBy(asc(serviceCategories.sortOrder), asc(serviceCategories.name));
  const assignments = await db.select({ staffId: staffServices.staffId, serviceId: services.id, serviceName: services.name }).from(staffServices)
    .innerJoin(services, and(eq(staffServices.serviceId, services.id), eq(services.businessId, context.businessId), eq(services.active, true)))
    .where(eq(staffServices.businessId, context.businessId));
  const shifts = await db.select().from(workingHours).where(eq(workingHours.businessId, context.businessId)).orderBy(asc(workingHours.weekday), asc(workingHours.startMinutes));
  const absences = await db.select().from(staffAbsences).where(eq(staffAbsences.businessId, context.businessId)).orderBy(asc(staffAbsences.startsAt));
  const invitations = await db.select().from(staffInvitations).where(eq(staffInvitations.businessId, context.businessId)).catch(() => []);

  return <main className="dashboard-shell"><AppNav businessName={context.businessName} role={context.role}/>
    <div className="page-heading"><div><p className="eyebrow">Organizzazione</p><h1>Staff</h1></div><p className="muted">Operatori, competenze, turni, assenze e accessi all’app Staff.</p></div>
    {inviteParams.errore ? <p className="error-message" role="alert">{inviteParams.errore}</p> : null}
    {inviteParams.invito && inviteParams.invito.startsWith(`${(process.env.BETTER_AUTH_URL ?? process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "")}/staff-invite/`) && /\/staff-invite\/[A-Za-z0-9_-]{32,}$/.test(inviteParams.invito) ? <div className="panel" id="staff-invite-link"><strong>{inviteParams.inviato === "1" ? "Invito inviato via email." : "Invito creato."}</strong><p className="muted">Puoi anche condividere questo link personale (valido 7 giorni, una sola volta):</p><div className="dash-copy"><input readOnly value={inviteParams.invito} aria-label="Link di invito"/><a className="ghost-button link-button" href={`https://wa.me/?text=${encodeURIComponent(`Ecco il tuo invito all’app Alpha Prenota Staff: ${inviteParams.invito}`)}`} target="_blank" rel="noreferrer">WhatsApp</a></div></div> : null}
    {!emailConfigured ? <div className="empty-state"><strong>Invio email non ancora attivo.</strong><br/>Configura RESEND_API_KEY e RESEND_FROM_EMAIL su Railway. Gli inviti inseriti resteranno pronti per il reinvio.</div> : null}
    <section className="management-grid compact-management-grid"><details className="panel action-disclosure"><summary><span><b>Nuovo operatore</b><small>Aggiungi una persona allo staff</small></span><i>＋</i></summary><div className="action-disclosure-body"><form action={createStaffMember} className="compact-form stacked"><input name="name" placeholder="Nome e cognome" required/><input name="title" placeholder="Ruolo, es. Hair stylist"/><input name="email" type="email" placeholder="Email per invito (opzionale)"/><p className="muted">Se inserisci l’email, il sistema invia automaticamente il link di registrazione.</p><button className="primary-button">Aggiungi operatore</button></form>
      {context.role === "OWNER" ? ownerIsOperator ? <p className="status-pill">Il titolare è già presente come operatore.</p> : <form action={createOwnerStaffProfile} className="category-assignment"><p className="muted">Lavori anche nel salone? Crea il tuo profilo operativo senza un secondo account.</p><button className="ghost-button">Aggiungi titolare come operatore</button></form> : null}
    </div></details>
    {staff.length ? <details className="panel action-disclosure"><summary><span><b>Turni giornalieri</b><small>Configura orari e turnazioni</small></span><i>＋</i></summary><div className="action-disclosure-body"><WorkingDayForm action={saveWorkingDayState} staff={staff.map(({ id, name }) => ({ id, name }))} weekdays={weekdays}/></div></details> : null}</section>
    {staff.length ? <section className="management-grid compact-management-grid"><details className="panel action-disclosure"><summary><span><b>Associa servizi</b><small>Imposta le competenze dello staff</small></span><i>＋</i></summary><div className="action-disclosure-body">{catalog.length ? <form action={assignService} className="compact-form stacked"><select name="staffId">{staff.map(s=><option value={s.id} key={s.id}>{s.name}</option>)}</select><select name="serviceId">{catalog.map(s=><option value={s.id} key={s.id}>{s.name}</option>)}</select><button className="primary-button">Abilita servizio</button></form> : <p className="muted">Crea prima un servizio.</p>} {categories.length ? <form action={assignCategory} className="compact-form stacked category-assignment"><select name="staffId">{staff.map(s=><option value={s.id} key={s.id}>{s.name}</option>)}</select><select name="categoryId">{categories.map(c=><option value={c.id} key={c.id}>{c.name}</option>)}</select><button className="ghost-button">Abilita intera categoria</button></form> : null}</div></details>
    <details className="panel action-disclosure"><summary><span><b>Registra assenza</b><small>Blocca una fascia non disponibile</small></span><i>＋</i></summary><div className="action-disclosure-body"><AbsenceForm action={addAbsence} staff={staff.map(({ id, name }) => ({ id, name }))}/></div></details></section> : null}
    <section className="list-section"><h2>Operatori</h2>{staff.length ? <div className="data-list">{staff.map(member => {
      const memberAssignments = assignments.filter(assignment => assignment.staffId === member.id);
      const memberShifts = shifts.filter(shift => shift.staffId === member.id);
      const memberAbsences = absences.filter(absence => absence.staffId === member.id);
      const invitation = invitations.find(item => item.staffId === member.id);
      const isOwnerOperator = member.userId === context.user.id;
      return <article className="data-row staff-row" key={member.id}><div className="staff-card-main"><h3>{member.name} {isOwnerOperator ? <span className="status-pill">Titolare</span> : null}</h3><p className="muted">{member.title || "Operatore"}</p><div className="staff-compact-stats"><span>{memberAssignments.length} servizi</span><span>{memberShifts.length} turni</span>{member.userId ? <span>Account collegato</span> : null}</div><details className="staff-compact-details"><summary>Gestisci operatore</summary><div className="staff-compact-body">
        {!isOwnerOperator ? <div className="category-assignment"><strong>Accesso app Staff</strong><p className="muted">L’operatore entra nell’app con Google o con il codice via email e vede solo il proprio lavoro.</p>{member.userId ? <><p><span className="status-pill">Accesso app Staff attivo</span>{invitation ? <> · {invitation.email}</> : null}</p><form action={revokeStaffAccess} className="compact-form"><input type="hidden" name="staffId" value={member.id}/><ConfirmSubmitButton className="danger-button" message={`Revocare l’accesso all’app di ${member.name}? Lo storico resta invariato.`}>Revoca accesso</ConfirmSubmitButton></form></> : invitation ? <><p><strong>Email:</strong> {invitation.email}</p><p><span className="status-pill">{invitation.sentAt ? "Invito inviato" : "Invito da inviare"}</span> · scade il {invitation.expiresAt.toLocaleDateString("it-IT")}</p>{invitation.lastError ? <p className="form-error">{invitation.lastError}</p> : null}<form action={inviteStaffMember} className="compact-form"><input type="hidden" name="staffId" value={member.id}/><input type="hidden" name="email" value={invitation.email}/><button className="ghost-button">Reinvia invito</button></form><form action={revokeStaffAccess} className="compact-form"><input type="hidden" name="staffId" value={member.id}/><button className="ghost-button">Annulla invito</button></form></> : <form action={inviteStaffMember} className="compact-form stacked"><input type="hidden" name="staffId" value={member.id}/><input name="email" type="email" placeholder="Email operatore" required/><button className="ghost-button">Invita all’app</button></form>}</div> : null}
        <div className="staff-services"><strong>Servizi associati</strong>{memberAssignments.length ? <div className="assignment-list">{memberAssignments.map(assignment => <form action={removeAssignedService} className="assignment-chip" key={assignment.serviceId}><input type="hidden" name="staffId" value={member.id}/><input type="hidden" name="serviceId" value={assignment.serviceId}/><span>{assignment.serviceName}</span><ConfirmSubmitButton className="assignment-remove" message={`Rimuovere ${assignment.serviceName} da ${member.name}?`}>Rimuovi</ConfirmSubmitButton></form>)}</div> : <p className="muted">Nessun servizio associato.</p>}</div>
        <div className="staff-services"><strong>Turni</strong>{memberShifts.length ? memberShifts.map(shift => {
          const weekdayIndex = weekdayValues.indexOf(shift.weekday);
          const dayShifts = memberShifts.filter(item => item.weekday === shift.weekday); const shiftNumber = dayShifts.findIndex(item => item.id === shift.id) + 1; const shiftLabel = `${weekdays[weekdayIndex]} · ${shiftNumber}° turno · ${formatMinutes(shift.startMinutes)}–${formatMinutes(shift.endMinutes)}`;
          return <details className="edit-disclosure" key={shift.id}><summary>{shiftLabel}</summary><form action={updateWorkingHours} className="compact-form stacked"><input type="hidden" name="id" value={shift.id}/><select name="weekday" defaultValue={weekdayIndex}>{weekdays.map((day, index) => <option value={index} key={day}>{day}</option>)}</select><div className="form-row"><label>Inizio<input name="start" type="time" defaultValue={formatMinutes(shift.startMinutes)} required/></label><label>Fine<input name="end" type="time" defaultValue={formatMinutes(shift.endMinutes)} required/></label></div><button className="ghost-button">Salva turno</button></form><form action={deleteWorkingHours} className="button-row"><input type="hidden" name="id" value={shift.id}/><ConfirmSubmitButton message={`Eliminare il turno ${shiftLabel} di ${member.name}?`}>Elimina turno</ConfirmSubmitButton></form></details>;
        }) : <p className="muted">Nessun turno configurato.</p>}</div>
        {memberAbsences.length ? <p><strong>Assenze:</strong> {memberAbsences.map(absence => `${absence.startsAt.toLocaleDateString("it-IT")}–${absence.endsAt.toLocaleDateString("it-IT")}`).join(", ")}</p> : null}
        <details className="edit-disclosure"><summary>Modifica operatore</summary><form action={updateStaffMember} className="compact-form stacked"><input type="hidden" name="id" value={member.id}/><input name="name" defaultValue={member.name} required minLength={2}/><input name="title" defaultValue={member.title ?? ""} placeholder="Ruolo"/><button className="ghost-button">Salva modifiche</button></form></details></div></details>
      </div><form action={deleteStaffMember} className="delete-form"><input type="hidden" name="id" value={member.id}/><details><summary className="danger-button">{isOwnerOperator ? "Rimuovi dall’agenda" : "Elimina operatore"}</summary><p className="muted">{isOwnerOperator ? "Il titolare resterà attivo come account." : "Confermi la rimozione di "}{!isOwnerOperator ? member.name : ""}?</p><button className="danger-button" type="submit">Conferma eliminazione</button></details></form></article>;
    })}</div> : <div className="empty-state">Nessun operatore ancora.</div>}</section>
  </main>;
}






