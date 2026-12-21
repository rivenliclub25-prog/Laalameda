// Reducir fotos en el navegador antes de subirlas (GASTOS.md §11: ~1.400 px, JPEG, 150–250 kB).

/** Lado mayor de la foto reducida, en píxeles. */
const LADO = 1400;

async function decodificar(archivo: Blob): Promise<{ fuente: CanvasImageSource; ancho: number; alto: number; cerrar: () => void }> {
  // createImageBitmap respeta la orientación EXIF de la cámara del móvil.
  if ('createImageBitmap' in window) {
    try {
      const bmp = await createImageBitmap(archivo, { imageOrientation: 'from-image' });
      return { fuente: bmp, ancho: bmp.width, alto: bmp.height, cerrar: () => bmp.close() };
    } catch {
      // Algunos navegadores no aceptan la opción: se prueba con <img>.
    }
  }
  const url = URL.createObjectURL(archivo);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return { fuente: img, ancho: img.naturalWidth, alto: img.naturalHeight, cerrar: () => URL.revokeObjectURL(url) };
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  }
}

/**
 * Devuelve la foto reducida a JPEG. Si no se puede leer (p. ej. HEIC en un navegador que no lo abre),
 * lanza un error con un texto para el usuario.
 */
export async function reducirFoto(archivo: File, calidad = 0.78): Promise<Blob> {
  let img: Awaited<ReturnType<typeof decodificar>>;
  try {
    img = await decodificar(archivo);
  } catch {
    throw new Error('No se ha podido leer esa imagen. Haz la foto con la cámara o elige una JPG.');
  }
  try {
    const escala = Math.min(1, LADO / Math.max(img.ancho, img.alto));
    const ancho = Math.max(1, Math.round(img.ancho * escala));
    const alto = Math.max(1, Math.round(img.alto * escala));
    const canvas = document.createElement('canvas');
    canvas.width = ancho;
    canvas.height = alto;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('sin canvas');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, ancho, alto);
    ctx.drawImage(img.fuente, 0, 0, ancho, alto);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', calidad));
    if (!blob) throw new Error('sin blob');
    return blob;
  } catch {
    throw new Error('No se ha podido preparar la foto. Inténtalo otra vez.');
  } finally {
    img.cerrar();
  }
}
