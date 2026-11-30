"use client";

import { createContext, useContext, useState } from "react";

/**
 * Shared state of one application page: the documents card asks the decision panel to pre-tick a
 * document after a file-type mismatch (spec §9.2).
 */
type ReviewContextValue = {
  pretickedDocument: string | null;
  pretickDocument: (id: string) => void;
};

const ReviewContext = createContext<ReviewContextValue>({
  pretickedDocument: null,
  pretickDocument: () => {},
});

export function ReviewProvider({ children }: { children: React.ReactNode }) {
  const [pretickedDocument, setPreticked] = useState<string | null>(null);
  return (
    <ReviewContext.Provider value={{ pretickedDocument, pretickDocument: setPreticked }}>
      {children}
    </ReviewContext.Provider>
  );
}

export function useReviewContext(): ReviewContextValue {
  return useContext(ReviewContext);
}
