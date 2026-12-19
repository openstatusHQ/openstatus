export async function Page() {
  const queryClient = getQueryClient();
  await queryClient.prefetchQuery(trpc.report.get.queryOptions({ id: 1 }));
  return (
    <HydrateClient>
      <Client />
    </HydrateClient>
  );
}

export function Dynamic({ key }: { key: string }) {
  const getQueryData = "size";
  return <p>{String(new Map([[key, 1]])[getQueryData])}</p>;
}

export function Computed({ handlers }: { handlers: Record<string, () => void> }) {
  const getQueryData = "run";
  handlers[getQueryData]();
  return null;
}

export function Client() {
  const { data } = useQuery(trpc.report.get.queryOptions({ id: 1 }));
  return <p>{String(data)}</p>;
}
