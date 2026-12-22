import { Link } from 'react-router-dom';
import { EmptyState, KyleAvatar } from '@/components/ui';

export default function NotFound() {
  return (
    <EmptyState icon={<KyleAvatar size={64} />} title={<h1>Page not found</h1>} body="HIMMEL looked everywhere but couldn't find that page."
      action={<Link className="btn btn-primary" to="/">Back to dashboard</Link>} />
  );
}
