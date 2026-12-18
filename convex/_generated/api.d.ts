/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as academic from '../academic.js';
import type * as admissionNumbers from '../admissionNumbers.js';
import type * as analytics from '../analytics.js';
import type * as backups from '../backups.js';
import type * as classes from '../classes.js';
import type * as collab from '../collab.js';
import type * as handovers from '../handovers.js';
import type * as interventions from '../interventions.js';
import type * as invitations from '../invitations.js';
import type * as learners from '../learners.js';
import type * as lib_admissionNumbers from '../lib/admissionNumbers.js';
import type * as lib_assessment from '../lib/assessment.js';
import type * as lib_authz from '../lib/authz.js';
import type * as lib_defaults from '../lib/defaults.js';
import type * as lib_officialDocuments from '../lib/officialDocuments.js';
import type * as lib_owop from '../lib/owop.js';
import type * as lib_pull from '../lib/pull.js';
import type * as lib_workspace from '../lib/workspace.js';
import type * as marks from '../marks.js';
import type * as messages from '../messages.js';
import type * as migrations from '../migrations.js';
import type * as notifications from '../notifications.js';
import type * as orderOfMerit from '../orderOfMerit.js';
import type * as owop from '../owop.js';
import type * as reports from '../reports.js';
import type * as results from '../results.js';
import type * as schools from '../schools.js';
import type * as subjects from '../subjects.js';
import type * as sync from '../sync.js';
import type * as users from '../users.js';

import type { ApiFromModules, FilterApi, FunctionReference } from 'convex/server';

declare const fullApi: ApiFromModules<{
  academic: typeof academic;
  admissionNumbers: typeof admissionNumbers;
  analytics: typeof analytics;
  backups: typeof backups;
  classes: typeof classes;
  collab: typeof collab;
  handovers: typeof handovers;
  interventions: typeof interventions;
  invitations: typeof invitations;
  learners: typeof learners;
  'lib/admissionNumbers': typeof lib_admissionNumbers;
  'lib/assessment': typeof lib_assessment;
  'lib/authz': typeof lib_authz;
  'lib/defaults': typeof lib_defaults;
  'lib/officialDocuments': typeof lib_officialDocuments;
  'lib/owop': typeof lib_owop;
  'lib/pull': typeof lib_pull;
  'lib/workspace': typeof lib_workspace;
  marks: typeof marks;
  messages: typeof messages;
  migrations: typeof migrations;
  notifications: typeof notifications;
  orderOfMerit: typeof orderOfMerit;
  owop: typeof owop;
  reports: typeof reports;
  results: typeof results;
  schools: typeof schools;
  subjects: typeof subjects;
  sync: typeof sync;
  users: typeof users;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<typeof fullApi, FunctionReference<any, 'public'>>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<typeof fullApi, FunctionReference<any, 'internal'>>;

export declare const components: {};
