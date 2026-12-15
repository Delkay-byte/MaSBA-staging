import type { Tutorial } from './types';

/**
 * Written walkthroughs for teachers.
 *
 * Plain English only. Each step points at a real control through `data-tour`.
 */
export const TUTORIALS: Tutorial[] = [
  {
    id: 'app-tour',
    title: 'A tour of MaSBA',
    summary: 'Where everything lives, from classes to backups.',
    audience: 'all',
    steps: [
      {
        title: 'Welcome to MaSBA',
        body: 'MaSBA helps you organise classes, enter marks, calculate results and understand how your learners are doing. This short tour shows you around.',
      },
      {
        route: '/',
        target: '[data-tour="overview-kpis"]',
        title: 'Your overview',
        body: 'The overview shows the class you are working on: learners, subjects, marks entered and what still needs attention.',
        fallback: 'The overview appears once you have a class. You can create one from Classes.',
      },
      {
        route: '/classes',
        target: '[data-tour="classes-actions"]',
        title: 'Classes',
        body: 'A class holds your learners and subjects for one term. Create or open classes here.',
        fallback: 'Open Classes from the sidebar or the All Sections menu, then create a class.',
      },
      {
        route: '/learners',
        target: '[data-tour="learners-register"]',
        title: 'Learners',
        body: 'The learner register for the selected class. Add, rename or mark learners as transferred here.',
        fallback: 'Choose a class first. The register then opens on this page.',
      },
      {
        route: '/marks',
        target: '[data-tour="marks-toolbar"]',
        title: 'Marks entry',
        body: 'This is where you enter marks. It saves to this device first, then to the school records when you are online.',
        fallback: 'Open a class with subjects to see the marks toolbar.',
      },
      {
        route: '/results',
        target: '[data-tour="results-tabs"]',
        title: 'Results',
        body: 'Subject totals, subject positions and overall positions. Overall positions wait until every required subject is complete.',
        fallback: 'Results appear after marks are imported or entered.',
      },
      {
        route: '/analytics',
        target: '[data-tour="analytics-tabs"]',
        title: 'Analytics',
        body: 'Class averages, subject comparison, boys and girls comparison and learner performance.',
        fallback: 'Open Analytics from the All Sections menu if it is not shown in the bottom bar.',
      },
      {
        route: '/archives',
        target: '[data-tour="archives-drive"]',
        title: 'Archives and backup',
        body: 'Past terms, full backups, exports and Google Drive backup live here.',
        fallback: 'Open Archives from the All Sections menu.',
      },
      {
        route: '/settings',
        target: '[data-tour="settings-lock"]',
        title: 'Settings',
        body: 'Your school details, device lock, local encryption, shared classes and support tools.',
        fallback: 'Open Settings from the bottom bar or the All Sections menu.',
      },
      {
        route: '/help',
        target: '[data-tour="help-tutorials"]',
        title: 'Help',
        body: 'Open any tutorial again from here at any time.',
        fallback: 'Open Help from the All Sections menu.',
      },
    ],
  },
  {
    id: 'create-class',
    title: 'Create a class',
    summary: 'Academic year, term, class and subjects.',
    audience: 'admin',
    steps: [
      {
        route: '/classes',
        target: '[data-tour="classes-actions"]',
        title: 'Start a class',
        body: 'Open Classes. Create the academic year and term first if they do not exist, then create the class.',
        fallback: 'Classes open after you enter the workspace.',
      },
      {
        route: '/classes',
        target: '[data-tour="classes-actions"]',
        title: 'Choose the year and term',
        body: 'Create the academic year and term on the Classes page, then choose the class you are working on. Everything else follows this choice.',
        fallback: 'Open Classes from the sidebar or the All Sections menu.',
      },
      {
        target: '[data-tour="classes-subjects"]',
        title: 'Add subjects',
        body: 'Each subject has an assessment scheme: continuous assessment components plus one examination. Marks use that scheme.',
        fallback: 'Open a class to see its subjects.',
      },
      {
        route: '/settings',
        target: '[data-tour="settings-shared"]',
        title: 'Assign teachers',
        body: 'If teachers share the class, the Class Teacher assigns subjects to them. Only assigned teachers can enter those marks.',
        fallback: 'Teacher assignment is available when a shared class exists.',
      },
    ],
  },
  {
    id: 'add-learners',
    title: 'Add learners',
    summary: 'Manual entry, Excel import and the class register.',
    audience: 'all',
    steps: [
      {
        route: '/learners',
        target: '[data-tour="learners-actions"]',
        title: 'The learner register',
        body: 'This list is the class register. Search it, add one learner, or import many at once.',
        fallback: 'Choose a class first.',
      },
      {
        route: '/import',
        target: '[data-tour="import-dropzone"]',
        title: 'Import from Excel',
        body: 'Drop your workbook here. MaSBA reads it in the browser, shows a preview, and never changes the original file.',
      },
      {
        route: '/learners',
        target: '[data-tour="learners-register"]',
        title: 'Review the register',
        body: 'After importing, check names and gender here. Learner identities stay stable across terms.',
        fallback: 'Choose a class first.',
      },
    ],
  },
  {
    id: 'marks-entry',
    title: 'Enter marks safely',
    summary: 'Keyboard entry, autosave, offline work and conflicts.',
    audience: 'all',
    steps: [
      {
        route: '/marks',
        target: '[data-tour="marks-toolbar"]',
        title: 'Choose class and subject',
        body: 'Pick the subject at the top. Tabs show each subject and how many marks are still missing.',
        fallback: 'Open a class with subjects to enter marks.',
      },
      {
        target: '[data-tour="marks-grid"]',
        title: 'Enter marks',
        body: 'Type a mark and press Enter or Tab. Arrow keys move between cells. You can paste a block from Excel.',
        fallback: 'The grid appears when a class and subject exist.',
      },
      {
        target: '[data-tour="marks-status"]',
        title: 'Saved on device',
        body: 'Each cell is saved to this device first. "Saved on device" is not the same as "synced with school records".',
        fallback: 'The status badge is in the toolbar.',
      },
      {
        target: '[data-tour="marks-undo"]',
        title: 'Undo',
        body: 'Undo the last change if you typed the wrong mark.',
        fallback: 'Undo is in the header.',
      },
      {
        target: '[data-tour="marks-submission"]',
        title: 'Offline and submission',
        body: 'Offline marks stay on the device and sync later. When online, review and submit the subject to the school records.',
        fallback: 'Submission appears when cloud records are configured.',
      },
    ],
  },
  {
    id: 'results',
    title: 'Understand results',
    summary: 'Subject totals, positions, overall positions and finalization.',
    audience: 'all',
    steps: [
      {
        route: '/results',
        target: '[data-tour="results-tabs"]',
        title: 'Results views',
        body: 'Switch between class results, learner results, subject results and finalization.',
      },
      {
        target: '[data-tour="results-table"]',
        title: 'Subject and overall positions',
        body: 'Each subject is ranked on its own. Overall position averages required subjects and stays unavailable until they are complete.',
        fallback: 'Import or enter marks to see results.',
      },
      {
        target: '[data-tour="results-tabs"]',
        title: 'Finalize only when complete',
        body: 'Finalizing protects the results. Reopening needs a reason and is recorded in the audit trail.',
      },
    ],
  },
  {
    id: 'analytics',
    title: 'Read the analytics',
    summary: 'Class, subject, gender, learner strengths and support needs.',
    audience: 'all',
    steps: [
      {
        route: '/analytics',
        target: '[data-tour="analytics-tabs"]',
        title: 'Class and subject analysis',
        body: "Every view states its scope and sample size. A subject result is never called a learner's overall strength.",
      },
      {
        route: '/intelligence',
        target: '[data-tour="intelligence-tabs"]',
        title: 'Learner intelligence',
        body: 'See learner profiles, strengths, support needs, gender context and assessment quality.',
      },
      {
        route: '/interventions',
        target: '[data-tour="interventions-register"]',
        title: 'Support interventions',
        body: 'Record what you tried for a learner and the evidence of whether it helped.',
      },
    ],
  },
  {
    id: 'backup',
    title: 'Backup and recovery',
    summary: 'Excel exports, full backups, Google Drive and restoring.',
    audience: 'all',
    steps: [
      {
        route: '/archives',
        target: '[data-tour="archives-drive"]',
        title: 'Google Drive backup',
        body: 'Connect Google Drive to keep private JSON backups. MaSBA only sees files it creates.',
        fallback: 'Google Drive needs a configured client ID and your permission.',
      },
      {
        target: '[data-tour="archives-restore"]',
        title: 'Restore carefully',
        body: 'A restore replaces the workspace after showing a preview. A recovery copy of the previous version is kept on the device.',
      },
      {
        target: '[data-tour="archives-exports"]',
        title: 'Exports',
        body: 'Download the full backup and CSV exports for reports. Keep learner files on trusted devices only.',
      },
    ],
  },
  {
    id: 'collaboration',
    title: 'Work with other teachers',
    summary: 'Class teacher, subject teacher, invitations, submission and conflicts.',
    audience: 'all',
    steps: [
      {
        route: '/settings',
        target: '[data-tour="settings-shared"]',
        title: 'Shared classes',
        body: 'Accept invitations, see members and revoke access here. The Class Teacher can invite another teacher.',
        fallback: 'Shared classes appear after you sign in with Google.',
      },
      {
        route: '/marks',
        target: '[data-tour="marks-submission"]',
        title: 'Subject teacher',
        body: 'A subject teacher enters only assigned subjects, sees their own analysis immediately, then reviews and submits.',
        fallback: 'Submission appears when cloud records are configured.',
      },
      {
        route: '/results',
        target: '[data-tour="results-tabs"]',
        title: 'Class teacher',
        body: 'The class teacher sees each subject, its teacher and completion status, and finalizes only when everything is validated.',
      },
      {
        route: '/settings',
        target: '[data-tour="settings-shared"]',
        title: 'Conflicts and revocation',
        body: 'Conflicting marks need a decision: keep yours or use the server value. Revoked teachers keep their local copy, but the server rejects new writes.',
      },
    ],
  },
];

export function findTutorial(id: string): Tutorial | undefined {
  return TUTORIALS.find((tutorial) => tutorial.id === id);
}
