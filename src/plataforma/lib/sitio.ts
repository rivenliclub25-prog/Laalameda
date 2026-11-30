// Datos fijos del bar y rutas públicas de la web, que usan todas las áreas (ARQUITECTURA.md, A1).

export const siteConfig = {
  name: 'La Alameda',
  city: 'Salamanca',
  address: 'Paseo de Carmelitas, 57, 37002 Salamanca',
  phoneDisplay: '682 469 060',
  whatsapp: '34682469060',
  hours: 'Lunes a domingo · 09:30 — 03:00',
  mapsUrl: 'https://maps.app.goo.gl/wENtQKSLx1kEcGnX7',
  mapsEmbed:
    'https://maps.google.com/maps?q=Paseo%20de%20Carmelitas%2C%2057%2C%2037002%20Salamanca&t=&z=16&ie=UTF8&iwloc=B&output=embed',
  instagram: 'https://www.instagram.com/laalameda_bar',
} as const;

export const publicBaseUrl = import.meta.env.BASE_URL.endsWith('/')
  ? import.meta.env.BASE_URL
  : `${import.meta.env.BASE_URL}/`;

export function publicAssetUrl(path: string): string {
  return `${publicBaseUrl}${path.replace(/^\/+/, '')}`;
}
