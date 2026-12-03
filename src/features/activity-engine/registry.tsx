import { Code2, FileCheck2, Layers, Presentation, SearchCheck, Wrench } from 'lucide-react';
import type { ReactElement } from 'react';
import type { ActivityType } from '@/types/domain';
import {
  type ActivityWorkSurfaceProps,
  CodingWorkspaceSurface,
  CustomSchemaSurface,
  LinkedChallengeRoomSurface,
  WrittenResponseSurface,
} from './renderers/ActivityFormatSurfaces';
import { UnsupportedActivityRenderer } from './renderers/UnsupportedActivityRenderer';

export type { ActivityWorkSurfaceProps } from './renderers/ActivityFormatSurfaces';

export interface ActivityRegistryEntry {
  type: ActivityType;
  label: string;
  shortTag: string;
  defaultIcon: typeof Layers;
  supportsDirectWorkspace: boolean;
  renderSurface: (props: ActivityWorkSurfaceProps) => ReactElement;
}

export const ACTIVITY_RENDERER_REGISTRY: Readonly<Record<ActivityType, ActivityRegistryEntry>> = {
  interactive_quiz: {
    type: 'interactive_quiz',
    label: 'Interactive Quiz',
    shortTag: 'QUIZ',
    defaultIcon: Layers,
    supportsDirectWorkspace: false,
    renderSurface: (props) => <LinkedChallengeRoomSurface props={props} />,
  },
  puzzle_escape_room: {
    type: 'puzzle_escape_room',
    label: 'Puzzle / Escape Room',
    shortTag: 'ESCAPE ROOM',
    defaultIcon: Layers,
    supportsDirectWorkspace: false,
    renderSurface: (props) => <LinkedChallengeRoomSurface props={props} />,
  },
  coding_activity: {
    type: 'coding_activity',
    label: 'Coding Activity',
    shortTag: 'CODING',
    defaultIcon: Code2,
    supportsDirectWorkspace: true,
    renderSurface: (props) => <CodingWorkspaceSurface props={props} />,
  },
  document_task: {
    type: 'document_task',
    label: 'Document Task',
    shortTag: 'DOCUMENT',
    defaultIcon: FileCheck2,
    supportsDirectWorkspace: true,
    renderSurface: (props) => (
      <WrittenResponseSurface
        props={props}
        label="Submission Summary Notes (Optional unless required)"
        placeholder="Summarize key findings or document notes accompanying your uploaded file..."
      />
    ),
  },
  research_case_study: {
    type: 'research_case_study',
    label: 'Research / Case Study',
    shortTag: 'CASE STUDY',
    defaultIcon: SearchCheck,
    supportsDirectWorkspace: true,
    renderSurface: (props) => (
      <WrittenResponseSurface
        props={props}
        label="Research Brief & Case Analysis"
        placeholder="Document your methodology, architectural analysis, and conclusions..."
      />
    ),
  },
  presentation_project: {
    type: 'presentation_project',
    label: 'Presentation / Project',
    shortTag: 'PROJECT',
    defaultIcon: Presentation,
    supportsDirectWorkspace: true,
    renderSurface: (props) => (
      <WrittenResponseSurface
        props={props}
        label="Project Abstract & Architecture Overview"
        placeholder="Describe your demo pitch, architecture highlights, and supporting materials..."
      />
    ),
  },
  custom_activity: {
    type: 'custom_activity',
    label: 'Custom Activity',
    shortTag: 'CUSTOM',
    defaultIcon: Wrench,
    supportsDirectWorkspace: true,
    renderSurface: (props) => <CustomSchemaSurface props={props} />,
  },
};

export function renderRegisteredActivitySurface(props: ActivityWorkSurfaceProps): ReactElement {
  if (!Object.hasOwn(ACTIVITY_RENDERER_REGISTRY, props.activityType)) {
    return <UnsupportedActivityRenderer activityType={props.activityType} />;
  }
  const entry = ACTIVITY_RENDERER_REGISTRY[props.activityType as ActivityType];
  return entry.renderSurface(props);
}
