import type { Profile } from '@qoodish/api-contract';
import { use, useContext } from 'react';
import ProfileContext from '../context/ProfileContext.ts';

export default function useProfile(): Profile | null {
  return use(useContext(ProfileContext));
}
