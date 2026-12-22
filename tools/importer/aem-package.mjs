/*
 * What the pages' package (Adobe's packaging library) needs besides the pages:
 * - their images, each one a finished AEM asset, as in an exported package (Adobe's WKND sample):
 *   its original, thumbnails, id, details and state. AEM doesn't process images that arrive in a
 *   package, and its authoring screens don't offer an asset without these
 * - a version of its own: AEM takes a package of the same name and version for the one it has
 */
import JSZip from 'jszip';
import sharp from 'sharp';
import { basename, dirname } from 'node:path';

const NAMESPACES = 'xmlns:jcr="http://www.jcp.org/jcr/1.0" xmlns:nt="http://www.jcp.org/jcr/nt/1.0" xmlns:sling="http://sling.apache.org/jcr/sling/1.0" xmlns:mix="http://www.jcp.org/jcr/mix/1.0" xmlns:cq="http://www.day.com/jcr/cq/1.0" xmlns:tiff="http://ns.adobe.com/tiff/1.0/" xmlns:dam="http://www.day.com/dam/1.0" xmlns:dc="http://purl.org/dc/elements/1.1/"';
const xml = (attributes, content = '') => `<?xml version="1.0" encoding="UTF-8"?>
<jcr:root ${NAMESPACES} ${attributes}>${content}</jcr:root>
`;

const FOLDER = xml('jcr:primaryType="sling:Folder"');
/** The asset itself (mix:referenceable: AEM gives it an id). `size`: null when it can't be read. */
const asset = ({ path, type, data }, size) => xml('jcr:primaryType="dam:Asset" jcr:mixinTypes="[mix:referenceable]"', `
  <jcr:content jcr:primaryType="dam:AssetContent" cq:name="${basename(path)}" cq:parentPath="${dirname(path)}"
    dam:relativePath="${path.replace('/content/dam/', '')}"${size ? ' dam:assetState="processed"' : ''}>
    <metadata jcr:primaryType="nt:unstructured" dc:format="${type}" dam:MIMEtype="${type}" dam:size="{Long}${data.length}"${size
  ? ` tiff:ImageWidth="{Long}${size.width}" tiff:ImageLength="{Long}${size.height}"` : ''}/>
    <related jcr:primaryType="nt:unstructured"/>
  </jcr:content>
`);
const file = (type) => xml('jcr:primaryType="nt:file"', `
  <jcr:content jcr:primaryType="nt:resource" jcr:mimeType="${type}"/>
`);

// the renditions AEM's own processing makes, which its screens show
const RENDITIONS = [
  ['cq5dam.thumbnail.48.48.png', 48], ['cq5dam.thumbnail.140.100.png', 140, 100],
  ['cq5dam.thumbnail.319.319.png', 319], ['cq5dam.web.1280.1280.jpeg', 1280],
];

/** @returns {Promise<{ size: Object|null, renditions: Array<[string, string, Buffer]> }>} */
async function render(data) {
  try {
    const { width, height } = await sharp(data).metadata();
    const renditions = await Promise.all(RENDITIONS.map(async ([name, w, h = w]) => {
      const image = sharp(data).rotate().resize(w, h, { fit: 'inside', withoutEnlargement: true });
      return name.endsWith('.png') ? [name, 'image/png', await image.png().toBuffer()]
        : [name, 'image/jpeg', await image.flatten({ background: '#fff' }).jpeg().toBuffer()];
    }));
    return { size: { width, height }, renditions };
  } catch {
    // (left for AEM: Reprocess Assets)
    return { size: null, renditions: [] };
  }
}

/**
 * Completes a package. Each image is a filter of its own that only adds: nothing else in its
 * folder is touched, and an image already in AEM keeps its details, e.g. its title (its file is
 * written again, but a name stands for one picture: import-pages.mjs imageNames).
 * @param {Buffer} data The package
 * @param {Array<{ path: string, type: string, data: Buffer }>} images `path`: in AEM
 *   (/content/dam/…)
 * @param {string} version
 * @returns {Promise<Buffer>}
 */
export async function completePackage(data, images, version) {
  const zip = await JSZip.loadAsync(data);
  const filterFile = 'META-INF/vault/filter.xml';
  const filters = images.map(({ path }) => `  <filter root="${path}" mode="merge_properties"></filter>\n`);
  const filter = await zip.file(filterFile).async('string');
  if (!filter.includes('</workspaceFilter>')) throw new Error('the package has no filter to add the images to');
  zip.file(filterFile, filter.replace('</workspaceFilter>', `\n${filters.join('')}</workspaceFilter>`));
  const propertiesFile = 'META-INF/vault/properties.xml';
  const properties = await zip.file(propertiesFile).async('string');
  const versioned = properties.replace(/(<entry key=["']version["'])(?:\/>|><\/entry>)/, `$1>${version}</entry>`);
  if (versioned === properties) throw new Error('the package has no version to set');
  zip.file(propertiesFile, versioned);
  const rendered = await Promise.all(images.map((image) => render(image.data)));
  images.forEach((image, i) => {
    const { size, renditions } = rendered[i];
    // (the folders: made when AEM doesn't have them yet)
    for (let folder = dirname(image.path); folder !== '/content'; folder = dirname(folder)) {
      zip.file(`jcr_root${folder}/.content.xml`, FOLDER);
    }
    const root = `jcr_root${dirname(image.path)}/${basename(image.path)}`;
    zip.file(`${root}/.content.xml`, asset(image, size));
    [['original', image.type, image.data], ...renditions].forEach(([name, type, content]) => {
      zip.file(`${root}/_jcr_content/renditions/${name}`, content);
      zip.file(`${root}/_jcr_content/renditions/${name}.dir/.content.xml`, file(type));
    });
  });
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
