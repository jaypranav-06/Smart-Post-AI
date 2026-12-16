import { Link } from 'react-router-dom';

// Not found page
// Shown when the web address does not match any page.
export default function NotFoundPage() {
  return (
    <div className="min-h-screen bg-black flex flex-col items-center justify-center gap-4 px-4 text-center">
      <p className="text-xs font-semibold uppercase tracking-widest text-blue-400">404</p>
      <h1 className="text-2xl font-bold text-white">Page not found</h1>
      <p className="max-w-xs text-sm text-gray-400">
        The page you're looking for doesn't exist or may have moved.
      </p>
      <Link
        to="/dashboard"
        className="mt-2 rounded-lg bg-blue-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-blue-500"
      >
        Back to dashboard
      </Link>
    </div>
  );
}
