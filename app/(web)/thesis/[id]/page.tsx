import WorkspaceShell from './components/WorkspaceShell'

export default async function ThesisPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return <WorkspaceShell sessionId={id} />
}
