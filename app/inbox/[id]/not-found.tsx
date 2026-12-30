import Link from 'next/link';

export default function ConversationNotFound() {
  return <div className="inbox-state"><strong>Conversation not found</strong><p>It may have been removed.</p><Link href="/inbox">Back to conversations</Link></div>;
}
