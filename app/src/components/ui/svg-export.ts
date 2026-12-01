const INLINED_PROPERTIES = [
  'fill',
  'stroke',
  'stroke-width',
  'stroke-dasharray',
  'stroke-linecap',
  'stroke-linejoin',
  'opacity',
  'paint-order',
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
] as const;

const MAX_CANVAS_SIDE = 16000;
const MAX_CANVAS_AREA = 200_000_000;
const PNG_SCALE = 2;

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

export const serializeSvg = (source: SVGSVGElement, width: number, height: number, background: string): string => {
  const clone = source.cloneNode(true) as SVGSVGElement;
  const sourceElements = source.querySelectorAll('*');
  const cloneElements = clone.querySelectorAll('*');
  sourceElements.forEach((element, index) => {
    const computed = getComputedStyle(element);
    const target = cloneElements[index] as SVGElement;
    const style = INLINED_PROPERTIES.map((property) => `${property}:${computed.getPropertyValue(property)}`).join(';');
    target.setAttribute('style', style);
    target.removeAttribute('class');
  });
  clone.setAttribute('xmlns', SVG_NAMESPACE);
  clone.setAttribute('width', String(width));
  clone.setAttribute('height', String(height));
  clone.setAttribute('viewBox', `0 0 ${width} ${height}`);
  clone.removeAttribute('style');
  const backdrop = document.createElementNS(SVG_NAMESPACE, 'rect');
  backdrop.setAttribute('width', '100%');
  backdrop.setAttribute('height', '100%');
  backdrop.setAttribute('fill', background);
  clone.insertBefore(backdrop, clone.firstChild);
  return new XMLSerializer().serializeToString(clone);
};

const download = (blob: Blob, fileName: string): void => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

export const downloadSvg = (markup: string, fileName: string): void => {
  download(new Blob([markup], { type: 'image/svg+xml' }), fileName);
};

export const downloadPng = async (markup: string, width: number, height: number, fileName: string): Promise<void> => {
  const scale = Math.min(
    PNG_SCALE,
    MAX_CANVAS_SIDE / width,
    MAX_CANVAS_SIDE / height,
    Math.sqrt(MAX_CANVAS_AREA / (width * height)),
  );
  const url = URL.createObjectURL(new Blob([markup], { type: 'image/svg+xml' }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(width * scale);
    canvas.height = Math.floor(height * scale);
    const context = canvas.getContext('2d');
    if (!context) {
      return;
    }
    context.scale(scale, scale);
    context.drawImage(image, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (blob) {
      download(blob, fileName);
    }
  } finally {
    URL.revokeObjectURL(url);
  }
};
