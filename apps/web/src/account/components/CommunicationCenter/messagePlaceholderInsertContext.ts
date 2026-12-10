import { createContext } from "react";

export const MessagePlaceholderInsertContext = createContext<(tag: string) => void>(
  () => undefined,
);
