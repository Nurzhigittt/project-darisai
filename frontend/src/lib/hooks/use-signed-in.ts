"use client";

import { useEffect, useState } from "react";

import { getProfessorSession } from "@/lib/auth/professor";

/** Whether a lecturer is signed in on this device. False on the server and on the first paint. */
export function useSignedIn(): boolean {
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => {
    setSignedIn(getProfessorSession() !== null);
  }, []);
  return signedIn;
}
