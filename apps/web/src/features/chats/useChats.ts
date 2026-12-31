import { keepPreviousData, useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import type { WaChat, WaChatLine, WaChatList, WaChatReplyInput, WaChatSince } from "@sampada/shared";
import { api } from "../../lib/api";
import { authHeaders, useAuthStore } from "../../stores/authStore";

const only = (o: Record<string, string | undefined>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v)) as Record<string, string>;

/** Who wrote to the bot, the latest first. */
export function useChatList(since: WaChatSince, q: string) {
  const token = useAuthStore((s) => s.token);
  return useInfiniteQuery({
    queryKey: ["chats", "list", since, q],
    enabled: !!token,
    placeholderData: keepPreviousData,
    refetchInterval: 20_000,
    initialPageParam: "",
    queryFn: ({ pageParam }) => api.get("whatsapp/chats", { headers: authHeaders(token), searchParams: only({ since, q, before: pageParam }) }).json<WaChatList>(),
    getNextPageParam: (last) => (last.more ? last.data.at(-1)?.lastAt : undefined),
  });
}

/** One chat; opening it takes away the mark "new" in the list. */
export function useChat(phone: string | null) {
  const token = useAuthStore((s) => s.token);
  const qc = useQueryClient();
  return useInfiniteQuery({
    queryKey: ["chats", "one", phone],
    enabled: !!token && !!phone,
    retry: 1,
    refetchInterval: 10_000,
    initialPageParam: "",
    queryFn: async ({ pageParam }) => {
      const chat = await api.get(`whatsapp/chats/${phone}`, { headers: authHeaders(token), searchParams: only({ before: pageParam }) }).json<WaChat>();
      if (!pageParam && chat.person.unread) void qc.invalidateQueries({ queryKey: ["chats", "list"] });
      return chat;
    },
    getNextPageParam: (last) => (last.more ? last.data[0]?.at : undefined),
  });
}

/** Written but not sent yet: it is still there after a look at another chat. */
export const unsent = new Map<string, string>();

/** The office's answer. Done when the chat shows it. */
export function useReply(phone: string) {
  const token = useAuthStore((s) => s.token);
  const qc = useQueryClient();
  return useMutation<WaChatLine, Error, WaChatReplyInput>({
    mutationFn: (input) => api.post(`whatsapp/chats/${phone}/reply`, { headers: authHeaders(token), json: input, timeout: 30_000 }).json<WaChatLine>(),
    onSuccess: () => {
      unsent.delete(phone);
      void qc.invalidateQueries({ queryKey: ["chats", "list"] });
      return qc.invalidateQueries({ queryKey: ["chats", "one", phone] });
    },
  });
}

/** The bot may answer this customer again. */
export function useBotOn(phone: string) {
  const token = useAuthStore((s) => s.token);
  const qc = useQueryClient();
  return useMutation<void, Error, void>({
    mutationFn: async () => {
      await api.post(`whatsapp/chats/${phone}/bot-on`, { headers: authHeaders(token) });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["chats"] }),
  });
}

/** A photo, file or voice note of the customer; the caller revokes the address. */
export function useChatFile(phone: string) {
  const token = useAuthStore((s) => s.token);
  return useMutation<{ url: string; type: string }, Error, string>({
    mutationFn: async (id) => {
      const blob = await api.get(`whatsapp/chats/${phone}/file`, { headers: authHeaders(token), searchParams: { id }, timeout: 60_000 }).blob();
      return { url: URL.createObjectURL(blob), type: blob.type };
    },
  });
}
