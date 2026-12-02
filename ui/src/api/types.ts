import type { components, operations } from './schema'

type S = components['schemas']

export type Meeting = S['Meeting']
export type MeetingDetail = S['MeetingDetail']
export type MeetingPatch = S['MeetingPatch']
export type Job = S['Job']
export type Tag = S['Tag']
export type Summary = S['Summary']
export type SummaryVersion = S['SummaryVersion']
export type Transcript = S['Transcript']
export type Segment = S['Segment']
export type Speaker = S['Speaker']
export type StateSnapshot = S['StateSnapshot']
export type RecordingStatus = S['RecordingStatus']
export type Settings = S['SettingsOut']
export type SettingsPatch = S['SettingsPatch']
export type AudioDevices = S['AudioDevices']
export type EngineStatus = S['EngineStatus']
export type Template = S['Template']
export type WordList = S['WordList']

export type Space = Meeting['space']
export type EngineName = Meeting['engine']
export type MeetingsQuery = NonNullable<operations['listMeetings']['parameters']['query']>
