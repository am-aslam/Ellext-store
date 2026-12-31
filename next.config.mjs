/** @type {import('next').NextConfig} */
const nextConfig = {
  // Keep `next dev` artifacts isolated from `next build`; sharing `.next`
  // while both commands run can leave webpack manifests pointing at missing chunks.
  distDir: process.env.NODE_ENV === 'development' ? '.next-dev' : '.next',
  // Staff photos need a login, so their <Image> tags are `unoptimized`. Only shop photos and the logo are resized,
  // because the resizing address is public.
  images: { localPatterns: [{ pathname: '/api/shop/photo/*', search: '' }, { pathname: '/ellext-logo.png', search: '' }] },
};
export default nextConfig;
