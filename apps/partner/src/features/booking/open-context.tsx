"use client";

import { createContext, useContext, type ReactNode } from "react";

/** BP0a B1: the server-read booking switch for client parts of a page (fee hints, slot previews). Default closed. */
const BookingOpenContext = createContext(false);

export function BookingOpenProvider({ open, children }: { open: boolean; children: ReactNode }) {
  return <BookingOpenContext value={open}>{children}</BookingOpenContext>;
}

export const useBookingOpen = () => useContext(BookingOpenContext);
