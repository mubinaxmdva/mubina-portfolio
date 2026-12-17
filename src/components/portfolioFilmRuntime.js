import { toCanvas } from "html-to-image";
import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  DoubleSide,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  Scene,
  ShaderMaterial,
  SRGBColorSpace,
  WebGLRenderer,
} from "three";

const FILM_TURNS = 3.25;

function makeFilmMaterial(opacity) {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    uniforms: {
      uPortfolio: { value: null },
      uOpacity: { value: opacity },
    },
    vertexShader: `
      varying vec2 vFilmUv;
      varying vec3 vViewNormal;
      varying vec3 vViewPosition;

      void main() {
        vFilmUv = uv;
        vec4 viewPosition = modelViewMatrix * vec4(position, 1.0);
        vViewPosition = viewPosition.xyz;
        vViewNormal = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * viewPosition;
      }
    `,
    fragmentShader: `
      uniform sampler2D uPortfolio;
      uniform float uOpacity;
      varying vec2 vFilmUv;
      varying vec3 vViewNormal;
      varying vec3 vViewPosition;

      void main() {
        vec2 printUv = vFilmUv;
        vec3 normal = normalize(vViewNormal);

        if (!gl_FrontFacing) {
          printUv = vec2(1.0 - printUv.x, 1.0 - printUv.y);
          normal = -normal;
        }

        vec4 print = texture2D(uPortfolio, printUv);
        vec3 viewDirection = normalize(-vViewPosition);
        float fresnel = pow(1.0 - abs(dot(normal, viewDirection)), 3.0);
        vec3 lightDirection = normalize(vec3(-0.25, 0.55, 0.8));
        float reflection = pow(max(dot(reflect(-lightDirection, normal), viewDirection), 0.0), 28.0);
        vec3 reflectedFilm = print.rgb + vec3(0.7, 0.82, 1.0) * (fresnel * 0.11 + reflection * 0.18);

        gl_FragColor = vec4(clamp(reflectedFilm, 0.0, 1.0), print.a * uOpacity);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

function makeFlatGeometry(width, rows) {
  const geometry = new BufferGeometry();
  const positions = new Float32Array((rows + 1) * 2 * 3);
  const uvs = new Float32Array((rows + 1) * 2 * 2);
  const indices = [];

  for (let row = 0; row <= rows; row += 1) {
    const fraction = row / rows;
    for (let column = 0; column <= 1; column += 1) {
      const vertex = row * 2 + column;
      positions[vertex * 3] = column === 0 ? -width / 2 : width / 2;
      positions[vertex * 3 + 1] = 0;
      positions[vertex * 3 + 2] = 0;
      uvs[vertex * 2] = column;
      uvs[vertex * 2 + 1] = 1 - fraction;

      if (row < rows && column === 0) {
        const topLeft = vertex;
        const topRight = vertex + 1;
        const bottomLeft = vertex + 2;
        const bottomRight = vertex + 3;
        indices.push(
          topLeft,
          bottomLeft,
          topRight,
          topRight,
          bottomLeft,
          bottomRight,
        );
      }
    }
  }

  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function makeSpiralGeometry(width, radius, textureHeight, pixelScale) {
  const segments = 420;
  const totalAngle = FILM_TURNS * Math.PI * 2;
  const startAngle = Math.PI;
  const positions = new Float32Array((segments + 1) * 2 * 3);
  const uvs = new Float32Array((segments + 1) * 2 * 2);
  const indices = [];
  const arcLengths = new Float32Array(segments + 1);
  const innerRadius = Math.max(radius - FILM_TURNS * 1.15, radius * 0.58);

  let previousY;
  let previousZ;

  for (let row = 0; row <= segments; row += 1) {
    const fraction = row / segments;
    const angle = startAngle + totalAngle * fraction;
    const currentRadius = radius - (radius - innerRadius) * fraction;
    const y = currentRadius * Math.sin(angle);
    const z = radius + currentRadius * Math.cos(angle);

    if (row > 0) {
      arcLengths[row] =
        arcLengths[row - 1] + Math.hypot(y - previousY, z - previousZ);
    }
    previousY = y;
    previousZ = z;

    for (let column = 0; column <= 1; column += 1) {
      const vertex = row * 2 + column;
      positions[vertex * 3] = column === 0 ? -width / 2 : width / 2;
      positions[vertex * 3 + 1] = y;
      positions[vertex * 3 + 2] = z;
      uvs[vertex * 2] = column;
      uvs[vertex * 2 + 1] =
        1 - Math.min(1, (arcLengths[row] * pixelScale) / textureHeight);

      if (row < segments && column === 0) {
        const start = vertex;
        indices.push(
          start,
          start + 2,
          start + 1,
          start + 1,
          start + 2,
          start + 3,
        );
      }
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export async function createFilmRuntime(overlay) {
  let renderer;
  let flatGeometry;
  let spiralGeometry;
  let flatMaterial;
  let spiralMaterial;
  let texture;

  try {
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const documentHeight = Math.max(
      document.documentElement.scrollHeight,
      document.body.scrollHeight,
      viewportHeight,
    );
    const pixelScale = Math.min(
      1,
      12000 / documentHeight,
      8192 / viewportWidth,
    );
    const portfolioCanvas = await toCanvas(document.body, {
      backgroundColor: "#FFFCFD",
      height: documentHeight,
      width: viewportWidth,
      canvasHeight: documentHeight,
      canvasWidth: viewportWidth,
      pixelRatio: pixelScale,
      cacheBust: true,
      imagePlaceholder: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="675" viewBox="0 0 1200 675"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="#fce8f0"/><stop offset="1" stop-color="#eaf5ff"/></linearGradient></defs><rect width="1200" height="675" fill="url(#g)"/><circle cx="600" cy="337" r="145" fill="#f9d9e6"/><circle cx="600" cy="337" r="126" fill="#fcebf2"/><text x="600" y="355" text-anchor="middle" fill="#b74475" font-family="Arial,sans-serif" font-size="34" font-weight="700">Mivora · Selected project</text></svg>',
      )}`,
      onImageErrorHandler: () => undefined,
      style: { overflow: "visible" },
      filter: (element) => !element.classList?.contains("film-intro-overlay"),
    });

    const filmTexture = new CanvasTexture(portfolioCanvas);
    filmTexture.colorSpace = SRGBColorSpace;
    filmTexture.minFilter = LinearMipmapLinearFilter;
    filmTexture.magFilter = LinearFilter;
    filmTexture.generateMipmaps = true;
    texture = filmTexture;

    const scene = new Scene();
    const camera = new OrthographicCamera(
      -viewportWidth / 2,
      viewportWidth / 2,
      viewportHeight / 2,
      -viewportHeight / 2,
      0.1,
      2000,
    );
    camera.position.z = 1000;
    camera.lookAt(0, 0, 0);

    renderer = new WebGLRenderer({
      alpha: true,
      antialias: true,
      powerPreference: "high-performance",
      premultipliedAlpha: true,
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(viewportWidth, viewportHeight);
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = SRGBColorSpace;
    renderer.domElement.className = "film-intro-canvas";
    overlay.appendChild(renderer.domElement);

    const radius = Math.max(24, Math.min(46, viewportWidth * 0.055));
    const flatRows = Math.max(80, Math.ceil(viewportHeight / 7));
    flatGeometry = makeFlatGeometry(viewportWidth, flatRows);
    spiralGeometry = makeSpiralGeometry(
      viewportWidth,
      radius,
      portfolioCanvas.height,
      pixelScale,
    );
    flatMaterial = new MeshBasicMaterial({
      map: filmTexture,
      transparent: true,
      opacity: 0.98,
      side: DoubleSide,
      depthWrite: false,
    });
    spiralMaterial = makeFilmMaterial(0.68);
    spiralMaterial.uniforms.uPortfolio.value = filmTexture;

    const flatFilm = new Mesh(flatGeometry, flatMaterial);
    const rollFilm = new Mesh(spiralGeometry, spiralMaterial);
    flatFilm.renderOrder = 1;
    rollFilm.renderOrder = 2;
    scene.add(flatFilm, rollFilm);

    const travel = { distance: 0 };
    const startOffset = radius * 2.2;
    const totalDistance = startOffset + viewportHeight + radius + 16;
    const positions = flatGeometry.attributes.position;
    const uvs = flatGeometry.attributes.uv;
    const spiralUvs = spiralGeometry.attributes.uv;
    const spiralBaseUvs = new Float32Array(spiralUvs.array);
    const vertexCount = positions.count;
    const spiralVertexCount = spiralUvs.count;

    const drawFrame = (distance = travel.distance) => {
      const revealedLength = Math.max(0, distance - startOffset);
      const edgeY = viewportHeight / 2 + startOffset - distance;

      for (let vertex = 0; vertex < vertexCount; vertex += 1) {
        const rowFraction = Math.floor(vertex / 2) / flatRows;
        positions.setY(
          vertex,
          viewportHeight / 2 - revealedLength * rowFraction,
        );
        uvs.setY(
          vertex,
          1 -
            (revealedLength * rowFraction * pixelScale) /
              portfolioCanvas.height,
        );
      }

      const sourceOffset =
        (revealedLength * pixelScale) / portfolioCanvas.height;
      for (let vertex = 0; vertex < spiralVertexCount; vertex += 1) {
        spiralUvs.setY(vertex, spiralBaseUvs[vertex * 2 + 1] - sourceOffset);
      }

      positions.needsUpdate = true;
      uvs.needsUpdate = true;
      spiralUvs.needsUpdate = true;
      flatGeometry.computeBoundingSphere();
      rollFilm.position.set(0, edgeY, 0);
      renderer.render(scene, camera);
    };

    drawFrame(0);

    return {
      totalDistance,
      drawFrame,
      dispose() {
        renderer?.dispose();
        flatGeometry?.dispose();
        spiralGeometry?.dispose();
        flatMaterial?.dispose();
        spiralMaterial?.dispose();
        texture?.dispose();
        renderer?.domElement.remove();
      },
    };
  } catch (error) {
    renderer?.dispose();
    flatGeometry?.dispose();
    spiralGeometry?.dispose();
    flatMaterial?.dispose();
    spiralMaterial?.dispose();
    texture?.dispose();
    renderer?.domElement.remove();
    throw error;
  }
}
