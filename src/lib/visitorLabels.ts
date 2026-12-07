/** Friendly names for the admin "Website visitors" pages. */
export const SOURCE_NAMES: Record<string, string> = {
  google: "Google search", bing: "Bing search", yahoo: "Yahoo search", direct: "Typed the address / bookmark",
  facebook: "Facebook", instagram: "Instagram", whatsapp: "WhatsApp", linkedin: "LinkedIn", youtube: "YouTube",
  tiktok: "TikTok", "x / twitter": "X (Twitter)", "ai assistant": "AI assistant (ChatGPT etc.)", "other website": "Other websites",
};

export const PAGE_NAMES: Record<string, string> = {
  "/": "Home", "/products": "All products", "/brands": "Brands", "/services": "Services", "/events": "Events",
  "/careers": "Careers", "/contact": "Contact", "/cart": "Quote cart", "/enquiry": "Enquiry form", "/check-service": "Check Service", "/service-report": "Service reports",
};

export const ACTION_NAMES: Record<string, string> = {
  add_to_cart: "Added to quote cart", quotation_sent: "Sent a quotation request", enquiry_sent: "Sent an enquiry",
  service_request_sent: "Sent a service request", application_sent: "Sent a job application",
  whatsapp: "Clicked WhatsApp", phone: "Clicked a phone number", email: "Clicked an email address", search: "Searched",
};

export const DEVICE_NAMES: Record<string, string> = { phone: "Phone", tablet: "Tablet", computer: "Computer" };

type Named = { slug: string; name: string };
/** "Product: Mettler Toledo ..." / "Brand: Horiba" / "Home" / the address itself. */
export function pageName(path: string, products: Named[] = [], brands: Named[] = []) {
  if (PAGE_NAMES[path]) return PAGE_NAMES[path];
  const p = products.find((x) => "/products/" + x.slug === path);
  if (p) return `Product: ${p.name}`;
  const b = brands.find((x) => "/brands/" + x.slug === path);
  if (b) return `Brand: ${b.name}`;
  return path;
}

/** Product / brand slugs found in a list of page addresses (to look up their names). */
export const slugsIn = (paths: string[], prefix: "/products/" | "/brands/") =>
  [...new Set(paths.filter((p) => p.startsWith(prefix)).map((p) => p.slice(prefix.length)))].slice(0, 200);
