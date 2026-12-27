import { createContext, useContext } from 'react';
import { NO_SETUPS, type SetupLog } from '../lib/setups';

/** Which allocations the character had when */
const SetupLogContext = createContext<SetupLog>(NO_SETUPS);

export const SetupLogProvider = SetupLogContext.Provider;

export const useSetups = (): SetupLog => useContext(SetupLogContext);
