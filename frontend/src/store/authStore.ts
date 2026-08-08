import { create } from "zustand";
import { User } from "../types";

interface AuthState {
  user: User | null;
  token: string | null;
  login: (user: User, token: string) => void;
  logout: () => void;
}

const storedToken = localStorage.getItem("bharathmart_token");
const storedUser = localStorage.getItem("bharathmart_user");

export const useAuthStore = create<AuthState>((set) => ({
  user: storedUser ? (JSON.parse(storedUser) as User) : null,
  token: storedToken,
  login: (user, token) => {
    localStorage.setItem("bharathmart_token", token);
    localStorage.setItem("bharathmart_user", JSON.stringify(user));
    set({ user, token });
  },
  logout: () => {
    localStorage.removeItem("bharathmart_token");
    localStorage.removeItem("bharathmart_user");
    set({ user: null, token: null });
  },
}));
