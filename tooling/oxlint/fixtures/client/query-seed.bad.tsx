export async function Page() {
  const queryClient = getQueryClient();
  await queryClient.prefetchQuery(trpc.report.get.queryOptions({ id: 1 }));
  const report = queryClient.getQueryData(trpc.report.get.queryKey({ id: 1 })); // expect: no-query-seed
  return <Client initialReport={report} />;
}

export function Client({ initialReport }: { initialReport: unknown }) {
  const { data } = useQuery({
    ...trpc.report.get.queryOptions({ id: 1 }),
    initialData: initialReport, // expect: no-query-seed
  });
  return <p>{String(data)}</p>;
}

export function Quoted({ initialReport }: { initialReport: unknown }) {
  const { data } = useQuery({
    ...trpc.report.get.queryOptions({ id: 1 }),
    "initialData": initialReport, // expect: no-query-seed
  });
  return <p>{String(data)}</p>;
}
