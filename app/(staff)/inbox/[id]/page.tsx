import { notFound, redirect } from 'next/navigation';
import { ChatThread } from '@/components/inbox/chat-thread';
import { getCurrentUser } from '@/lib/auth';
import { getConversation } from '@/lib/commerce/staff-data';

export const dynamic = 'force-dynamic';

export default async function ConversationPage({ params }: { params: { id: string } }) {
  if (!await getCurrentUser()) redirect('/sign-in?next=%2Finbox');
  const conversation = await getConversation(params.id);
  if (!conversation) notFound();
  return <ChatThread key={conversation.id} conversation={conversation} />;
}
