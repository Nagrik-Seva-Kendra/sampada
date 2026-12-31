import { keepPreviousData, useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import type { WaChat, WaChatList, WaChatSince } from "@sampada/shared";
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
