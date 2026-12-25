/** Simple drawings of the two browsers' icons, so people can spot the right app on their device. */
export function ChromeIcon({ className }: { className?: string }) {
  const sector = 'M4.95 13A22 22 0 0 1 43.05 13H24A11 11 0 0 0 14.47 29.5Z';
  return (
    <svg className={className} viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <circle cx="24" cy="24" r="22" fill="#fff" />
      <path d={sector} fill="#ea4335" />
      <path d={sector} fill="#fbbc04" transform="rotate(120 24 24)" />
      <path d={sector} fill="#34a853" transform="rotate(240 24 24)" />
      <circle cx="24" cy="24" r="11" fill="#fff" />
      <circle cx="24" cy="24" r="8.6" fill="#4285f4" />
    </svg>
  );
}

export function SafariIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <circle cx="24" cy="24" r="22" fill="#fff" />
      <circle cx="24" cy="24" r="20" fill="#1f8ff2" />
      <path d="M24 4A20 20 0 0 1 44 24H4A20 20 0 0 1 24 4Z" fill="#4db4ff" opacity=".55" />
      <g stroke="#fff" strokeWidth="1.3" strokeLinecap="round" opacity=".9">
        {Array.from({ length: 24 }, (_, i) => <path key={i} d={i % 2 ? 'M24 6.2V8' : 'M24 6.2V9.4'} transform={`rotate(${i * 15} 24 24)`} />)}
      </g>
      <path d="M36.4 11.6 26.8 26.8 21.2 21.2Z" fill="#ff4b3e" />
      <path d="M11.6 36.4 21.2 21.2 26.8 26.8Z" fill="#fff" />
    </svg>
  );
}
