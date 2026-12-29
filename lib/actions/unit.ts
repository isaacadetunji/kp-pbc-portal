"use server";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { actionUser } from "@/lib/auth";

export async function chooseUnit(unitId: string) {
  await actionUser(["super_admin", "admin", "staff"]);
  (await cookies()).set("kp-unit", unitId, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax", httpOnly: true });
  revalidatePath("/dashboard", "layout");
}
