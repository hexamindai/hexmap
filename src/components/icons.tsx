// The app's icons: Lucide, behind the names the code used with Phosphor (minmux's set), so a
// call site keeps `<GitBranch size={14} weight="bold" />`. `weight` maps to Lucide's stroke:
// regular 1.75, bold and fill 2.25. Lucide draws its inner marks (✓, ✕, !) with the same
// stroke, so a solid fill would swallow them: "fill" is a bolder outline, never a filled shape.
import type { CSSProperties, AriaAttributes } from "react"
import {
  AppWindow,
  ArrowLeft as LArrowLeft,
  ArrowRight as LArrowRight,
  ArrowUp as LArrowUp,
  Bell as LBell,
  Bot,
  Check as LCheck,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  CircleAlert,
  CircleCheck,
  CircleDashed as LCircleDashed,
  CircleMinus,
  CircleX,
  Columns2,
  Contrast,
  Copy as LCopy,
  Ellipsis,
  ExternalLink,
  File as LFile,
  FileCode as LFileCode,
  FileText as LFileText,
  Folder as LFolder,
  FolderOpen as LFolderOpen,
  FolderPlus as LFolderPlus,
  FolderGit2,
  GitBranch as LGitBranch,
  GitMerge as LGitMerge,
  GitPullRequest as LGitPullRequest,
  Github,
  Globe as LGlobe,
  HardDrive,
  LayoutGrid,
  List,
  Map as LMap,
  Maximize2,
  MessageCircle,
  MessageSquareText,
  Minimize2,
  Minus as LMinus,
  Monitor,
  MonitorSmartphone,
  Moon as LMoon,
  Network,
  Palette as LPalette,
  PanelLeft,
  Pencil,
  Pin,
  PinOff,
  Plug,
  Plus as LPlus,
  ListChecks as LListChecks,
  ShieldCheck as LShieldCheck,
  Lock as LLock,
  Activity as LActivity,
  Rows2,
  Scan,
  RotateCcw,
  RotateCw,
  Search,
  Settings,
  ShieldAlert,
  Smartphone,
  Square as LSquare,
  SquareTerminal,
  Sun as LSun,
  Terminal as LTerminal,
  TriangleAlert,
  Type,
  Users,
  Wrench as LWrench,
  X as LX,
  Zap,
  ZoomIn as LZoomIn,
  ZoomOut as LZoomOut,
  type LucideIcon,
} from "lucide-react"

export type IconWeight = "thin" | "light" | "regular" | "bold" | "fill" | "duotone"

export interface IconProps extends AriaAttributes {
  size?: number | string
  weight?: IconWeight
  color?: string
  className?: string
  style?: CSSProperties
  mirrored?: boolean
  role?: string
}

const STROKE: Record<IconWeight, number> = {
  thin: 1.25,
  light: 1.5,
  regular: 1.75,
  bold: 2.25,
  fill: 2.25,
  duotone: 1.75,
}

function wrap(L: LucideIcon) {
  function Icon({ size = 16, weight = "regular", color, mirrored, style, ...rest }: IconProps) {
    return (
      <L
        size={size}
        color={color ?? "currentColor"}
        strokeWidth={STROKE[weight]}
        fill="none"
        aria-hidden={rest["aria-label"] ? undefined : true}
        style={mirrored ? { transform: "scaleX(-1)", ...style } : style}
        {...rest}
      />
    )
  }
  Icon.displayName = L.displayName
  return Icon
}

export const ArrowClockwise = wrap(RotateCw)
export const ArrowCounterClockwise = wrap(RotateCcw)
export const ArrowLeft = wrap(LArrowLeft)
export const ArrowRight = wrap(LArrowRight)
export const ArrowUp = wrap(LArrowUp)
export const ArrowSquareOut = wrap(ExternalLink)
export const Bell = wrap(LBell)
export const Robot = wrap(Bot)
export const Browser = wrap(AppWindow)
export const CaretDown = wrap(ChevronDown)
export const CaretRight = wrap(ChevronRight)
export const CaretUp = wrap(ChevronUp)
export const ChatCircle = wrap(MessageCircle)
export const ChatText = wrap(MessageSquareText)
export const Check = wrap(LCheck)
export const CheckCircle = wrap(CircleCheck)
export const CircleDashed = wrap(LCircleDashed)
export const CircleHalf = wrap(Contrast)
export const Columns = wrap(Columns2)
export const Copy = wrap(LCopy)
export const CornersIn = wrap(Minimize2)
export const CornersOut = wrap(Maximize2)
export const Desktop = wrap(Monitor)
export const DeviceMobile = wrap(Smartphone)
export const Devices = wrap(MonitorSmartphone)
export const DotsThree = wrap(Ellipsis)
export const File = wrap(LFile)
export const FileCode = wrap(LFileCode)
export const FileText = wrap(LFileText)
export const Folder = wrap(LFolder)
export const FolderOpen = wrap(LFolderOpen)
export const FolderPlus = wrap(LFolderPlus)
export const FolderGit = wrap(FolderGit2)
export const FolderSimple = wrap(LFolder)
export const GearSix = wrap(Settings)
export const GitBranch = wrap(LGitBranch)
export const GitMerge = wrap(LGitMerge)
export const GitPullRequest = wrap(LGitPullRequest)
export const GithubLogo = wrap(Github)
export const Globe = wrap(LGlobe)
export const Graph = wrap(Network)
export const HardDrives = wrap(HardDrive)
export const Lightning = wrap(Zap)
export const MapIcon = wrap(LMap)
export const ListBullets = wrap(List)
export const MagnifyingGlass = wrap(Search)
export const Minus = wrap(LMinus)
export const MinusCircle = wrap(CircleMinus)
export const Moon = wrap(LMoon)
export const Palette = wrap(LPalette)
export const PencilSimple = wrap(Pencil)
export const Plugs = wrap(Plug)
export const Plus = wrap(LPlus)
export const ListChecks = wrap(LListChecks)
export const ShieldCheck = wrap(LShieldCheck)
export const Lock = wrap(LLock)
export const Pulse = wrap(LActivity)
export const PushPin = wrap(Pin)
export const PushPinSlash = wrap(PinOff)
export const Rows = wrap(Rows2)
export const SidebarSimple = wrap(PanelLeft)
export const Square = wrap(LSquare)
export const SquaresFour = wrap(LayoutGrid)
export const ShieldWarning = wrap(ShieldAlert)
export const Sun = wrap(LSun)
export const Terminal = wrap(LTerminal)
export const TerminalWindow = wrap(SquareTerminal)
export const TextAa = wrap(Type)
export const UsersThree = wrap(Users)
export const Warning = wrap(TriangleAlert)
export const WarningCircle = wrap(CircleAlert)
export const Wrench = wrap(LWrench)
export const X = wrap(LX)
export const XCircle = wrap(CircleX)
export const ZoomIn = wrap(LZoomIn)
export const ZoomOut = wrap(LZoomOut)
export const ZoomFit = wrap(Scan)
