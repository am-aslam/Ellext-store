import type { Customer } from '@/lib/commerce/staff-types';

const colorCount = 4;

export function Avatar({ customer, large }: { customer: Customer; large?: boolean }) {
  const words = customer.name.split(/\s+/).filter(Boolean);
  const initials = [words[0], words.length > 1 ? words[words.length - 1] : ''].map(word => Array.from(word ?? '')[0] ?? '').join('').toUpperCase();
  const color = Array.from(customer.id).reduce((total, letter) => total + letter.charCodeAt(0), 0) % colorCount;
  return <span aria-hidden className={`inbox-avatar inbox-avatar-${color}${large ? ' inbox-avatar-large' : ''}`}>{initials}</span>;
}
