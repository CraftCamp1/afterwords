import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import {
  canUpdate,
  checkForUpdate,
  installUpdate,
  onUpdateAvailable,
  pendingUpdate,
  type UpdateInfo,
} from "../../shell/shell";

const KEY = ["app-update"] as const;

/** What the shell knows about a newer release: from its daily look, a look asked for here, or its event. */
export function useUpdate() {
  const queryClient = useQueryClient();
  const enabled = canUpdate();
  const known = useQuery({
    queryKey: KEY,
    queryFn: pendingUpdate,
    enabled,
    staleTime: Infinity,
  });
  useEffect(() => {
    if (!enabled) return;
    const stop = onUpdateAvailable((info) =>
      queryClient.setQueryData<UpdateInfo | null>(KEY, info),
    );
    return () => void stop.then((unlisten) => unlisten());
  }, [enabled, queryClient]);
  const check = useMutation({
    mutationFn: checkForUpdate,
    onSuccess: (info) => queryClient.setQueryData<UpdateInfo | null>(KEY, info),
  });
  const install = useMutation({ mutationFn: installUpdate });
  return { enabled, info: known.data ?? null, check, install };
}
