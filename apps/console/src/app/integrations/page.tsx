import { IntegrationsView } from './integrations-view';

export default async function IntegrationsPage({
  searchParams,
}: {
  searchParams: Promise<{ projectId?: string }>;
}) {
  const { projectId } = await searchParams;
  return <IntegrationsView initialProjectId={projectId ?? null} />;
}
