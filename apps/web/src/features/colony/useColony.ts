import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  ColonyDashboard,
  ColonyDeedPreview,
  ColonyGuidelineRow,
  ColonyImportResult,
  ColonyPhotoForm,
  ColonyPhotoResult,
  ColonyPlot,
  ColonyProject,
  ColonyProjectInput,
  ColonySale,
  ColonySaleInput,
  ColonySetupResult,
  ColonySetupSuggestion,
  ColonySoldPlotsInput,
} from "@sampada/shared";
import { api } from "../../lib/api";
import { shrinkPhoto } from "../../lib/shrinkPhoto";
import { authHeaders, useAuthStore } from "../../stores/authStore";

const useToken = () => useAuthStore((s) => s.token);

export function useColonyProjects() {
  const token = useToken();
  return useQuery({
    queryKey: ["colony", "projects"],
    enabled: !!token,
    // Web and API are deployed apart: from an API one version behind, the newer fields get their defaults.
    queryFn: async () =>
      (await api.get("colony/projects", { headers: authHeaders(token) }).json<ColonyProject[]>()).map((p) => ({ ...p, hasBlocks: p.hasBlocks ?? true, wording: p.wording ?? { buyer: "", payments: {} } })),
  });
}

export function useColonyData(projectId: string | null) {
  const token = useToken();
  const h = { headers: authHeaders(token) };
  const enabled = !!token && !!projectId;
  return {
    dashboard: useQuery({ queryKey: ["colony", projectId, "dashboard"], enabled, queryFn: () => api.get(`colony/projects/${projectId}/dashboard`, h).json<ColonyDashboard>() }),
    plots: useQuery({ queryKey: ["colony", projectId, "plots"], enabled, queryFn: () => api.get(`colony/projects/${projectId}/plots`, h).json<ColonyPlot[]>() }),
    sales: useQuery({ queryKey: ["colony", projectId, "sales"], enabled, queryFn: () => api.get(`colony/projects/${projectId}/sales`, h).json<ColonySale[]>() }),
  };
}

export function useColonyActions(projectId: string | null) {
  const token = useToken();
  const qc = useQueryClient();
  const h = { headers: authHeaders(token) };
  const onSuccess = () => qc.invalidateQueries({ queryKey: ["colony"] });
  const upload = (path: string, file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    return api.post(path, { ...h, body: fd }).json<ColonyImportResult>();
  };
  return {
    create: useMutation<ColonyProject, Error, ColonyProjectInput>({ mutationFn: (json) => api.post("colony/projects", { ...h, json }).json(), onSuccess }),
    save: useMutation<ColonyProject, Error, ColonyProjectInput>({ mutationFn: (json) => api.put(`colony/projects/${projectId}`, { ...h, json }).json(), onSuccess }),
    setupFile: useMutation<ColonySetupResult, Error, unknown>({ mutationFn: (json) => api.post("colony/setup-file", { ...h, json }).json(), onSuccess }),
    live: useMutation<ColonyProject, Error, boolean>({ mutationFn: (live) => api.put(`colony/projects/${projectId}/live`, { ...h, json: { live } }).json(), onSuccess }),
    suggest: useMutation<{ template: string; found: string[]; missing: string[] }, Error, string>({
      mutationFn: (deedId) => api.get(`colony/template-suggest/${deedId}`, h).json(),
    }),
    setupSuggest: useMutation<ColonySetupSuggestion, Error, string>({
      mutationFn: (extra) => api.get(`colony/projects/${projectId}/setup-suggest`, { ...h, searchParams: { extra } }).json(),
    }),
    importSold: useMutation<ColonyImportResult, Error, ColonySoldPlotsInput>({
      mutationFn: (json) => api.post(`colony/projects/${projectId}/plots/import-sold`, { ...h, json }).json(),
      onSuccess,
    }),
    corner: useMutation<ColonyPlot[], Error, { plotId: string; corner: boolean }>({
      mutationFn: ({ plotId, corner }) => api.put(`colony/projects/${projectId}/plots/${plotId}/corner`, { ...h, json: { corner } }).json(),
      onSuccess,
    }),
    guidelineSearch: useMutation<ColonyGuidelineRow[], Error, string>({
      mutationFn: (q) => api.get("colony/guideline-search", { ...h, searchParams: { q } }).json(),
    }),
    importPlots: useMutation<ColonyImportResult, Error, File>({ mutationFn: (f) => upload(`colony/projects/${projectId}/plots/import`, f), onSuccess }),
    importSales: useMutation<ColonyImportResult, Error, File>({ mutationFn: (f) => upload(`colony/projects/${projectId}/sales/import`, f), onSuccess }),
    createSale: useMutation<ColonySale, Error, ColonySaleInput>({ mutationFn: (json) => api.post(`colony/projects/${projectId}/sales`, { ...h, json }).json(), onSuccess }),
    updateSale: useMutation<ColonySale, Error, { id: string; input: ColonySaleInput }>({
      mutationFn: ({ id, input }) => api.put(`colony/projects/${projectId}/sales/${id}`, { ...h, json: input }).json(),
      onSuccess,
    }),
    /** Photos of cards / payments / the company's paper → the draft of a plot (or of an open sale) filled in. */
    photos: useMutation<ColonyPhotoResult, Error, { plotId: string; saleId?: string; form: ColonyPhotoForm; files: File[] }>({
      mutationFn: async ({ plotId, saleId, form, files }) => {
        const body = new FormData();
        body.append(saleId ? "saleId" : "plotId", saleId ?? plotId);
        body.append("form", JSON.stringify(form));
        // A card reads well at this size, and goes up quickly from a phone.
        for (const f of files) body.append("files", await shrinkPhoto(f, { over: 1024 * 1024, maxSide: 2200 }));
        // Several photos take the reader longer than a plain save.
        return api.post(`colony/projects/${projectId}/sales/photos`, { ...h, body, timeout: 180_000 }).json();
      },
      onSuccess,
    }),
    cancelSale: useMutation<ColonySale, Error, string>({ mutationFn: (id) => api.post(`colony/projects/${projectId}/sales/${id}/cancel`, h).json(), onSuccess }),
    preview: useMutation<ColonyDeedPreview, Error, string>({ mutationFn: (id) => api.get(`colony/projects/${projectId}/sales/${id}/preview`, h).json() }),
    deed: useMutation<ColonySale, Error, string>({ mutationFn: (id) => api.post(`colony/projects/${projectId}/sales/${id}/deed`, h).json(), onSuccess }),
  };
}
