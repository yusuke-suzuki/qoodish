import { createContext } from 'react';

const LeaveOnBlockContext = createContext<readonly number[]>([]);

export default LeaveOnBlockContext;
