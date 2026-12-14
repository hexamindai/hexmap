// The app's icons: Phosphor, behind one seam so a call site keeps `<GitBranch size={14} />`.
// Outline by default (Regular, drawn Bold at 14 px and under so thin strokes stay legible);
// `weight="fill"` marks state only: the page you're on, done, blocked, needs you, pinned.
// The generic agent icon (`Robot`) is our own: Lucide's bot shape drawn on Phosphor's grid.
import type { ComponentType } from "react"
import { shownWeight, type IconProps } from "../lib/icon-weight"
import { BotIcon } from "./bot-icon"
import { ProjectAddIcon as ProjectAddSvg, ProjectIcon as ProjectSvg } from "./project-icon"
import {
  ArrowClockwise as PArrowClockwise,
  ArrowCounterClockwise as PArrowCounterClockwise,
  ArrowLeft as PArrowLeft,
  ArrowRight as PArrowRight,
  ArrowSquareOut as PArrowSquareOut,
  ArrowUp as PArrowUp,
  Bell as PBell,
  Browser as PBrowser,
  CaretDown as PCaretDown,
  CaretRight as PCaretRight,
  CaretUp as PCaretUp,
  ChatCircle as PChatCircle,
  ChatText as PChatText,
  Check as PCheck,
  CheckCircle as PCheckCircle,
  CircleDashed as PCircleDashed,
  CircleHalf as PCircleHalf,
  Columns as PColumns,
  Copy as PCopy,
  CornersIn as PCornersIn,
  CornersOut as PCornersOut,
  Desktop as PDesktop,
  DeviceMobile as PDeviceMobile,
  Devices as PDevices,
  DotsThree as PDotsThree,
  File as PFile,
  FileCode as PFileCode,
  FileText as PFileText,
  Folder as PFolder,
  FolderOpen as PFolderOpen,
  FolderPlus as PFolderPlus,
  FolderSimple as PFolderSimple,
  GearSix as PGearSix,
  GitBranch as PGitBranch,
  GitMerge as PGitMerge,
  GitPullRequest as PGitPullRequest,
  GithubLogo as PGithubLogo,
  Globe as PGlobe,
  Graph as PGraph,
  HardDrives as PHardDrives,
  Lightning as PLightning,
  ListBullets as PListBullets,
  ListChecks as PListChecks,
  Lock as PLock,
  MagnifyingGlass as PMagnifyingGlass,
  MagnifyingGlassMinus as PMagnifyingGlassMinus,
  MagnifyingGlassPlus as PMagnifyingGlassPlus,
  MapTrifold as PMapTrifold,
  Minus as PMinus,
  MinusCircle as PMinusCircle,
  Moon as PMoon,
  Palette as PPalette,
  PencilSimple as PPencilSimple,
  Plugs as PPlugs,
  Plus as PPlus,
  Pulse as PPulse,
  PushPin as PPushPin,
  PushPinSlash as PPushPinSlash,
  Rows as PRows,
  Scan as PScan,
  ShieldCheck as PShieldCheck,
  ShieldWarning as PShieldWarning,
  SidebarSimple as PSidebarSimple,
  Square as PSquare,
  SquaresFour as PSquaresFour,
  Sun as PSun,
  Terminal as PTerminal,
  TerminalWindow as PTerminalWindow,
  TextAa as PTextAa,
  UsersThree as PUsersThree,
  Warning as PWarning,
  WarningCircle as PWarningCircle,
  Wrench as PWrench,
  X as PX,
  XCircle as PXCircle,
  type Icon as PhosphorIcon,
} from "@phosphor-icons/react"

export type { IconWeight, IconProps } from "../lib/icon-weight"

function wrap(P: PhosphorIcon | (ComponentType<IconProps> & { displayName?: string })) {
  function Icon({ size = 16, weight = "regular", color, ...rest }: IconProps) {
    return (
      <P
        size={size}
        weight={shownWeight(weight, size)}
        color={color ?? "currentColor"}
        aria-hidden={rest["aria-label"] ? undefined : true}
        {...rest}
      />
    )
  }
  Icon.displayName = P.displayName
  return Icon
}

// our own agent icon (Phosphor's Robot looks menacing)
export const Robot = wrap(BotIcon)
// our own project icon: the map's hexagon with a dot at its centre
export const ProjectIcon = wrap(ProjectSvg)
// …and its "new project" form: a plus where the dot is
export const ProjectAddIcon = wrap(ProjectAddSvg)
export const ArrowClockwise = wrap(PArrowClockwise)
export const ArrowCounterClockwise = wrap(PArrowCounterClockwise)
export const ArrowLeft = wrap(PArrowLeft)
export const ArrowRight = wrap(PArrowRight)
export const ArrowUp = wrap(PArrowUp)
export const ArrowSquareOut = wrap(PArrowSquareOut)
export const Bell = wrap(PBell)
export const Browser = wrap(PBrowser)
export const CaretDown = wrap(PCaretDown)
export const CaretRight = wrap(PCaretRight)
export const CaretUp = wrap(PCaretUp)
export const ChatCircle = wrap(PChatCircle)
export const ChatText = wrap(PChatText)
export const Check = wrap(PCheck)
export const CheckCircle = wrap(PCheckCircle)
export const CircleDashed = wrap(PCircleDashed)
export const CircleHalf = wrap(PCircleHalf)
export const Columns = wrap(PColumns)
export const Copy = wrap(PCopy)
export const CornersIn = wrap(PCornersIn)
export const CornersOut = wrap(PCornersOut)
export const Desktop = wrap(PDesktop)
export const DeviceMobile = wrap(PDeviceMobile)
export const Devices = wrap(PDevices)
export const DotsThree = wrap(PDotsThree)
export const File = wrap(PFile)
export const FileCode = wrap(PFileCode)
export const FileText = wrap(PFileText)
export const Folder = wrap(PFolder)
export const FolderOpen = wrap(PFolderOpen)
export const FolderPlus = wrap(PFolderPlus)
// Phosphor has no folder-with-git; a repo root is a plain folder
export const FolderGit = wrap(PFolderSimple)
export const FolderSimple = wrap(PFolderSimple)
export const GearSix = wrap(PGearSix)
export const GitBranch = wrap(PGitBranch)
export const GitMerge = wrap(PGitMerge)
export const GitPullRequest = wrap(PGitPullRequest)
export const GithubLogo = wrap(PGithubLogo)
export const Globe = wrap(PGlobe)
export const Graph = wrap(PGraph)
export const HardDrives = wrap(PHardDrives)
export const Lightning = wrap(PLightning)
export const MapIcon = wrap(PMapTrifold)
export const ListBullets = wrap(PListBullets)
export const MagnifyingGlass = wrap(PMagnifyingGlass)
export const Minus = wrap(PMinus)
export const MinusCircle = wrap(PMinusCircle)
export const Moon = wrap(PMoon)
export const Palette = wrap(PPalette)
export const PencilSimple = wrap(PPencilSimple)
export const Plugs = wrap(PPlugs)
export const Plus = wrap(PPlus)
export const ListChecks = wrap(PListChecks)
export const ShieldCheck = wrap(PShieldCheck)
export const Lock = wrap(PLock)
export const Pulse = wrap(PPulse)
export const PushPin = wrap(PPushPin)
export const PushPinSlash = wrap(PPushPinSlash)
export const Rows = wrap(PRows)
export const SidebarSimple = wrap(PSidebarSimple)
export const Square = wrap(PSquare)
export const SquaresFour = wrap(PSquaresFour)
export const ShieldWarning = wrap(PShieldWarning)
export const Sun = wrap(PSun)
export const Terminal = wrap(PTerminal)
export const TerminalWindow = wrap(PTerminalWindow)
export const TextAa = wrap(PTextAa)
export const UsersThree = wrap(PUsersThree)
export const Warning = wrap(PWarning)
export const WarningCircle = wrap(PWarningCircle)
export const Wrench = wrap(PWrench)
export const X = wrap(PX)
export const XCircle = wrap(PXCircle)
export const ZoomIn = wrap(PMagnifyingGlassPlus)
export const ZoomOut = wrap(PMagnifyingGlassMinus)
export const ZoomFit = wrap(PScan)
