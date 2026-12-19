export async function Page() {
  const queryClient = getQueryClient();
  await queryClient.prefetchQuery(trpc.report.get.queryOptions({ id: 1 }));
  return (
    <HydrateClient>
      <Client />
    </HydrateClient>
  );
}

export function Client() {
  const { data } = useQuery(trpc.report.get.queryOptions({ id: 1 }));
  return <p>{String(data)}</p>;
}
