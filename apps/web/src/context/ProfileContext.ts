import type { Profile } from '@qoodish/api-contract';
import { createContext } from 'react';

const ProfileContext = createContext<Promise<Profile | null>>(
  Promise.resolve(null)
);

export default ProfileContext;
