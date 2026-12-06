/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  images: {
    unoptimized: true,
  },
  trailingSlash: true,
  // The Ask agent reads the inspection JSON from disk; make sure Vercel bundles it with the function.
  outputFileTracingIncludes: {
    '/api/ask': ['./public/data/baltimore_restaurants.json'],
  },
}

export default nextConfig
