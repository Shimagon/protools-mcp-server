/**
 * PTSL Command IDs
 *
 * These are the command ID numbers from the PTSL.proto file.
 * Command IDs are just numbers - public knowledge, not copyrighted.
 */
export enum CommandId {
  // Connection
  RegisterConnection = 70,
  GetPTSLVersion = 55,

  // Session Management
  CreateSession = 0,
  OpenSession = 1,
  CloseSession = 17,
  SaveSession = 18,
  SaveSessionAs = 19,

  // Session Properties
  GetSessionName = 42,
  GetSessionPath = 43,
  GetSessionSampleRate = 35,
  GetSessionBitDepth = 36,
  GetSessionTimeCodeRate = 38,
  GetSessionStartTime = 44,
  GetSessionLength = 45,
  GetMainCounterFormat = 102,

  // Track Operations
  GetTrackList = 3,
  CreateNewTracks = 72,
  SelectTracksByName = 73,

  // Track Properties
  SetTrackMuteState = 85,
  SetTrackSoloState = 86,
  SetTrackRecordEnableState = 88,

  // Transport
  SetPlaybackMode = 32,
  SetRecordMode = 33,
  GetPlaybackMode = 56,
  GetRecordMode = 57,
  GetTransportState = 59,
  TogglePlayState = 64,
  ToggleRecordEnable = 65,
  PlayHalfSpeed = 66,
  RecordHalfSpeed = 67,

  // Editing
  Cut = 20,
  Copy = 21,
  Paste = 22,
  Clear = 23,

  // Edit Tools
  GetEditMode = 74,
  GetEditTool = 76,
  SetEditTool = 77,

  // Timeline
  SetTimelineSelection = 81,
  GetTimelineSelection = 82,

  // Undo/Redo
  Undo = 104,
  Redo = 105,

  // Memory Locations / Markers
  ClearMemoryLocation = 61,
  EditMemoryLocation = 68,
  GetMemoryLocations = 69,
  CreateMemoryLocation = 71,
  SelectMemoryLocation = 84,
  ClearAllMemoryLocations = 117,

  // Clips
  GetClipList = 125,
  GetTrackPlaylists = 154,
  GetPlaylistElements = 158,

  // Export
  ExportClipsAsFiles = 10,
  ExportMix = 28,
  ExportSessionInfoAsText = 30,

  // File Operations
  GetFileLocation = 16,
}

/**
 * Permission groups for fine-grained access control
 */
export enum PermissionGroup {
  CLIPBOARD = 'clipboard',          // Cut, Copy, Paste, Clear
  MEMORY = 'memory',                // Markers/memory locations (incl. SelectMemoryLocation = playhead jump)
  TRACK_STATE = 'track_state',      // Mute, Solo, Record Enable (persisted in .ptx)
  TRACK_STRUCTURE = 'track_structure', // Create/Delete tracks
  SESSION = 'session',              // Save, Open, Close, Create, SetPlaybackMode
  EXPORT = 'export',                // Export operations
  RECORDING = 'recording',          // Record mode/enable
  UNDO = 'undo',                    // Undo/Redo (mutates session, but lighter than SESSION; allow without unlocking Save)
}

/**
 * Map commands to their permission groups
 */
export const COMMAND_PERMISSION_GROUPS = new Map<number, PermissionGroup>([
  // Clipboard operations
  [CommandId.Cut, PermissionGroup.CLIPBOARD],
  [CommandId.Copy, PermissionGroup.CLIPBOARD],   // mutates PT clipboard, observable side effect
  [CommandId.Paste, PermissionGroup.CLIPBOARD],
  [CommandId.Clear, PermissionGroup.CLIPBOARD],

  // Memory locations/markers
  [CommandId.ClearMemoryLocation, PermissionGroup.MEMORY],
  [CommandId.EditMemoryLocation, PermissionGroup.MEMORY],
  [CommandId.CreateMemoryLocation, PermissionGroup.MEMORY],
  [CommandId.SelectMemoryLocation, PermissionGroup.MEMORY],   // moves playhead — UI side effect
  [CommandId.ClearAllMemoryLocations, PermissionGroup.MEMORY],

  // Track state (audit: SetTrackMute/SetTrackSolo state IS persisted in .ptx)
  [CommandId.SetTrackMuteState, PermissionGroup.TRACK_STATE],
  [CommandId.SetTrackSoloState, PermissionGroup.TRACK_STATE],
  [CommandId.SetTrackRecordEnableState, PermissionGroup.TRACK_STATE],

  // Track structure
  [CommandId.CreateNewTracks, PermissionGroup.TRACK_STRUCTURE],

  // Session operations
  [CommandId.CreateSession, PermissionGroup.SESSION],
  [CommandId.OpenSession, PermissionGroup.SESSION],
  [CommandId.CloseSession, PermissionGroup.SESSION],
  [CommandId.SaveSession, PermissionGroup.SESSION],
  [CommandId.SaveSessionAs, PermissionGroup.SESSION],
  [CommandId.SetPlaybackMode, PermissionGroup.SESSION],   // Loop/Dynamic Transport persists in session prefs

  // Export operations
  [CommandId.ExportClipsAsFiles, PermissionGroup.EXPORT],
  [CommandId.ExportMix, PermissionGroup.EXPORT],
  [CommandId.ExportSessionInfoAsText, PermissionGroup.EXPORT],

  // Recording
  [CommandId.SetRecordMode, PermissionGroup.RECORDING],
  [CommandId.ToggleRecordEnable, PermissionGroup.RECORDING],
  [CommandId.RecordHalfSpeed, PermissionGroup.RECORDING],

  // Undo / Redo (mutate session by definition; lighter group so undo can be allowed
  // without unlocking SaveSession etc.)
  [CommandId.Undo, PermissionGroup.UNDO],
  [CommandId.Redo, PermissionGroup.UNDO],
]);

/**
 * Commands that are always read-only (queries, playback control, ephemeral UI state).
 * These are always allowed and don't require any permissions.
 *
 * Removed from this set (now mapped to a PermissionGroup so ALLOW_WRITES gates them):
 *   - SetTrackMuteState/SetTrackSoloState  → TRACK_STATE  (persisted in .ptx)
 *   - SetPlaybackMode                      → SESSION      (persisted in session prefs)
 *   - Copy                                 → CLIPBOARD    (mutates PT clipboard)
 *   - SelectMemoryLocation                 → MEMORY       (already mapped to MEMORY group;
 *                                                          previously also listed here, which
 *                                                          short-circuited the gate)
 *   - Undo / Redo                          → UNDO         (session-mutating by definition)
 *   - GetMemoryLocations duplicate entry removed (was listed twice)
 *
 * Kept here intentionally (UI-only / ephemeral state, no .ptx delta):
 *   - SelectTracksByName, SetEditTool, SetTimelineSelection
 *   - TogglePlayState, PlayHalfSpeed (transport, no .ptx mutation)
 */
export const READ_ONLY_COMMANDS = new Set<number>([
  // Connection / version
  CommandId.RegisterConnection,
  CommandId.GetPTSLVersion,
  // Session info (read)
  CommandId.GetSessionName,
  CommandId.GetSessionPath,
  CommandId.GetSessionSampleRate,
  CommandId.GetSessionBitDepth,
  CommandId.GetSessionTimeCodeRate,
  CommandId.GetSessionStartTime,
  CommandId.GetSessionLength,
  CommandId.GetMainCounterFormat,
  CommandId.GetFileLocation,
  // Track / clip / marker / playlist read
  CommandId.GetTrackList,
  CommandId.GetMemoryLocations,
  CommandId.GetClipList,
  CommandId.GetTrackPlaylists,
  CommandId.GetPlaylistElements,
  // Transport read & ephemeral playback control (no .ptx mutation)
  CommandId.GetPlaybackMode,
  CommandId.GetRecordMode,
  CommandId.GetTransportState,
  CommandId.TogglePlayState,
  CommandId.PlayHalfSpeed,
  // Edit mode / tool read & UI-only set
  CommandId.GetEditMode,
  CommandId.GetEditTool,
  CommandId.SetEditTool,            // UI tool change, ephemeral
  CommandId.GetTimelineSelection,
  CommandId.SetTimelineSelection,   // UI selection, not persisted
  // Track selection (UI focus only)
  CommandId.SelectTracksByName,
]);

/**
 * Get the permission group for a command (if any)
 */
export function getCommandPermissionGroup(commandId: number): PermissionGroup | null {
  return COMMAND_PERMISSION_GROUPS.get(commandId) || null;
}

/**
 * Check if a command is read-only (always allowed)
 */
export function isReadOnlyCommand(commandId: number): boolean {
  return READ_ONLY_COMMANDS.has(commandId);
}

/**
 * Check if a command is an export command
 */
export function isExportCommand(commandId: number): boolean {
  return COMMAND_PERMISSION_GROUPS.get(commandId) === PermissionGroup.EXPORT;
}

// Legacy compatibility - keep old enums/functions for backwards compatibility
/**
 * @deprecated Use PermissionGroup instead
 */
export enum PermissionLevel {
  READ_ONLY = 0,
  NON_DESTRUCTIVE = 1,
  EXPORT = 2,
  DESTRUCTIVE = 3,
}

/**
 * @deprecated Use getCommandPermissionGroup instead
 */
export function getCommandPermissionLevel(commandId: number): PermissionLevel {
  if (isReadOnlyCommand(commandId)) {
    return PermissionLevel.READ_ONLY;
  }

  const group = getCommandPermissionGroup(commandId);
  if (!group) {
    return PermissionLevel.READ_ONLY;
  }

  // Map groups to legacy levels
  switch (group) {
    case PermissionGroup.EXPORT:
      return PermissionLevel.EXPORT;
    case PermissionGroup.SESSION:
    case PermissionGroup.RECORDING:
    case PermissionGroup.TRACK_STRUCTURE:
      return PermissionLevel.DESTRUCTIVE;
    case PermissionGroup.CLIPBOARD:
      // Cut/Clear are destructive, Copy/Paste depend on context
      if (commandId === CommandId.Copy) {
        return PermissionLevel.NON_DESTRUCTIVE;
      }
      return PermissionLevel.DESTRUCTIVE;
    default:
      return PermissionLevel.NON_DESTRUCTIVE;
  }
}

/**
 * Check if a command is a write operation (legacy compatibility)
 * @deprecated Use getCommandPermissionGroup instead
 */
export function isWriteCommand(commandId: number): boolean {
  return !isReadOnlyCommand(commandId);
}
