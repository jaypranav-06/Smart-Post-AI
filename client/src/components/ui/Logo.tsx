// Plain text logo: the product name. No image assets, so it is crisp at any size.
export default function Logo({ className = '' }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1.5 font-bold tracking-tight text-white ${className}`}>
      SmartPost
    </span>
  );
}
