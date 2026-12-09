// Three kanban columns of different heights in the brand colors. Also used as the browser
// tab icon (src/app/icon.svg); keep the two in step.
export const Logo = ({ className = "h-9 w-9" }: { className?: string }) => (
  <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
    <rect width="32" height="32" rx="8" fill="#032147" />
    <rect x="7" y="7" width="4.5" height="18" rx="2.25" fill="#ecad0a" />
    <rect x="13.75" y="7" width="4.5" height="12" rx="2.25" fill="#209dd7" />
    <rect x="20.5" y="7" width="4.5" height="15" rx="2.25" fill="#753991" />
  </svg>
);
