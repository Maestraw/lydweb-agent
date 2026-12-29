// The one place Firebase is loaded, for the functions, the connector and the tests alike.
import { initializeApp, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
/** db: the test server in the cloud has a database of its own, lydweb-test. */
export function fire({ db, ...options } = {}) {
  if (!getApps().some((a) => a.name === '[DEFAULT]')) initializeApp(Object.keys(options).length ? options : undefined); // firebase-functions makes an app of its own, with another name
  const fs = db ? getFirestore(db) : getFirestore();
  if (!fs.add) { fs.settings({ ignoreUndefinedProperties: true, ...(process.env.FIRESTORE_EMULATOR_HOST && process.env.TEST_DATABASE && { projectId: process.env.TEST_DATABASE }) }); fs.add = (n) => FieldValue.increment(n); fs.union = (...v) => FieldValue.arrayUnion(...v); }
  return { fs, auth: getAuth() };
}
