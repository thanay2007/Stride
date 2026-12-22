import { createContext, useContext } from "react";
import type { Store } from "@/lib/model";
export const Context = createContext<
  Store & {
    act: (
      action: string,
      body?: unknown,
      done?: (result: any) => void,
    ) => Promise<void>;
    open: (s: string) => void;
    busy: boolean;
    notify: (s: string) => void;
  }
>(null!);
export const useShop = () => useContext(Context);
export const link = (id: string) => "/products/" + id;
export const form = (e: React.FormEvent<HTMLFormElement>) => {
  e.preventDefault();
  return Object.fromEntries(new FormData(e.currentTarget)) as Record<
    string,
    string
  >;
};
