import ChatPanel from './components/ChatPanel'
import OutlinePanel from './components/OutlinePanel'
import EditorPanel from './components/EditorPanel'

export default function ThesisPage({ params }: { params: { id: string } }) {
  return (
    <div className="h-screen flex overflow-hidden bg-white">
      <div className="w-64 border-r border-gray-200 flex-shrink-0 bg-gray-50">
        <OutlinePanel sessionId={params.id} />
      </div>
      <div className="flex-1 overflow-auto">
        <EditorPanel sessionId={params.id} />
      </div>
      <div className="w-96 border-l border-gray-200 flex-shrink-0">
        <ChatPanel sessionId={params.id} />
      </div>
    </div>
  )
}
