import { requireBusinessContext } from "@/lib/business-context";
import { staffIdForUser, type ActorContext } from "@/modules/shared/application/actor";

/** Attore di dominio per le server action della dashboard. STAFF senza profilo collegato: nessun appuntamento consentito. */
export async function dashboardActor() {
  const context = await requireBusinessContext();
  const ownStaffId = context.role === "STAFF" ? await staffIdForUser(context.businessId, context.user.id) : undefined;
  const actor: ActorContext = {
    businessId: context.businessId,
    actorUserId: context.user.id,
    actorLabel: context.user.name || context.user.email,
    staffRestrictionId: context.role === "STAFF" ? ownStaffId ?? "00000000-0000-0000-0000-000000000000" : undefined,
  };
  return { context, actor, ownStaffId };
}
