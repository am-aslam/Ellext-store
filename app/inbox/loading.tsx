import { LoadingAnimation } from '@/components/loading-animation';

export default function InboxLoading() {
  return <div className="inbox-state"><LoadingAnimation label="Loading messages" /></div>;
}
