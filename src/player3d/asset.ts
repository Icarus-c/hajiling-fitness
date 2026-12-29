/** Reads the files described in docs/FORMAT.md.
 * Vendored from talktofit-3d-exercises web/src/player (MIT, see
 * docs/licenses/TalktoFit-MIT.txt), pinned at TALKTOFIT_COMMIT.
 * Local change: Library takes an injected byte loader instead of fetching
 * a data folder URL, so built-in / cached / on-demand-downloaded assets
 * share one path (native/exercise3dAssets.ts). */

export type Sex = 'male' | 'female'
export type Vec3 = [number, number, number]

export interface Framing {
  center: Vec3
  from: Vec3
  height: number
  width: number
  radius?: number
}

export interface Header {
  layout: Record<string, [offset: number, bytes: number]>
  counts: number[]
  colors: number[]
}

export interface ClipHeader extends Header {
  rig: string
  rigHash: string
  fps: number
  steps: number[][]
  paths: Record<string, string>
  offsets?: string[]
  timings?: Record<string, string>
  overheadSwitch?: string
  prop?: string
  propJoints?: string[]
  stationary?: string
  /** Machines that stand still: name, position, and turn as a quaternion. */
  pieces?: [string, number, number, number, number, number, number, number][]
  /** Machine parts that move as they are. Their places are in the section `<path>Rigid`. */
  rigid?: string[]
  parts?: number[][]
  /** Height of a water surface. */
  water?: number
  shadows?: [number, number, number, number][]
  bounds?: [Vec3, Vec3]
  camera: Framing
  guides?: Record<string, Framing>
}

export interface RigHeader extends Header {
  joints: string[]
}

type Numbers = Float32Array | Uint16Array | Uint8Array
type Maker<T extends Numbers> = {
  new (buffer: ArrayBuffer, offset: number, length: number): T
  BYTES_PER_ELEMENT: number
}

export class Asset<H extends Header = Header> {
  constructor(
    readonly header: H,
    private readonly bytes: ArrayBuffer,
    private readonly start = 0,
  ) {}

  has(key: string) {
    return key in this.header.layout
  }

  array<T extends Numbers>(key: string, Type: Maker<T>): T {
    const span = this.header.layout[key]
    if (!span) throw new Error(`Missing section "${key}"`)
    const [offset, size] = span
    const from = this.start + offset
    if (offset < 0 || from + size > this.bytes.byteLength || size % Type.BYTES_PER_ELEMENT) {
      throw new Error(`Damaged section "${key}"`)
    }
    return new Type(this.bytes, from, size / Type.BYTES_PER_ELEMENT)
  }

  floats(key: string) {
    return this.array(key, Float32Array)
  }
}

/** A clip is one file: "TTF1", the payload offset, a JSON header, the payload. */
export function readClip(bytes: ArrayBuffer): Asset<ClipHeader> {
  const view = new DataView(bytes)
  if (bytes.byteLength < 16 || view.getUint32(0) !== 0x54544631) throw new Error('Not a TTF1 clip')
  const start = view.getUint32(4, true)
  if (start < 16 || start % 16 || start >= bytes.byteLength) throw new Error('Damaged TTF1 clip')
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 8, start - 8))) as ClipHeader
  return new Asset(header, bytes, start)
}

/** Loads one data file by relative path, e.g. "clips/barbell-squat-male.bin". */
export type AssetLoader = (path: string, signal?: AbortSignal) => Promise<ArrayBuffer>

/** Fetches clips, and keeps the rigs and equipment that many clips share. */
export class Library {
  private readonly shared = new Map<string, Promise<Asset>>()

  constructor(private readonly loadBytes: AssetLoader) {}

  async clip(id: string, sex: Sex, signal?: AbortSignal) {
    return readClip(await this.loadBytes(`clips/${id}-${sex}.bin`, signal))
  }

  rig(name: string) {
    return this.pair('rigs', name) as Promise<Asset<RigHeader>>
  }

  equipment(name: string) {
    return this.pair('equipment', name)
  }

  skinBytes(sex: Sex) {
    return this.loadBytes(`skins/${sex}.jpg`)
  }

  private pair(folder: string, name: string) {
    const path = `${folder}/${name}`
    let asset = this.shared.get(path)
    if (!asset) {
      asset = Promise.all([
        this.loadBytes(`${path}.json`).then(
          (bytes) => JSON.parse(new TextDecoder().decode(bytes)) as Header,
        ),
        this.loadBytes(`${path}.bin`),
      ]).then(([header, bytes]) => new Asset(header, bytes))
      // A failed download may be tried again.
      asset.catch(() => this.shared.delete(path))
      this.shared.set(path, asset)
    }
    return asset
  }
}
