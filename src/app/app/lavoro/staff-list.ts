import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { staffMembers } from "@/db/schema";

export function activeStaff(businessId: string) {
  return db.select({ id: staffMembers.id, name: staffMembers.name }).from(staffMembers).where(and(eq(staffMembers.businessId, businessId), eq(staffMembers.active, true))).orderBy(asc(staffMembers.name));
}
