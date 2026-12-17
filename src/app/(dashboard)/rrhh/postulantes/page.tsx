"use client";

import { Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { Postulantes } from "@/components/rrhh/postulantes";

// RRHH › Postulantes (src/components/rrhh/postulantes.tsx).
export default function PostulantesPage() {
  // useSearchParams (el ?p= de la campanita) necesita un límite de Suspense.
  return (
    <Suspense fallback={<Skeleton className="h-64 w-full" />}>
      <Postulantes />
    </Suspense>
  );
}
