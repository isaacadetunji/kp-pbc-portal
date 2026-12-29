"use client";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { Availability } from "@/lib/planning";

/** Leave and workload for everyone in the unit across the chosen dates. */
export function useAvailability(unitId: string | undefined, from: string, to: string) {
  const [map, setMap] = useState<Map<string, Availability>>(new Map());
  useEffect(() => {
    if (!unitId || !(from || to)) return setMap(new Map());
    let live = true;
    createClient()
      .rpc("staff_availability", { p_unit_id: unitId, p_from: from || to, p_to: to || from })
      .then(({ data }: { data: Availability[] | null }) => { if (live) setMap(new Map((data ?? []).map((a) => [a.user_id, a]))); });
    return () => { live = false; };
  }, [unitId, from, to]);
  return map;
}
