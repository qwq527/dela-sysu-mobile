import { agentContract } from '../../../core/protocol/agent';
import { createClient } from '../../../core/protocol/contract';
import { communityContract } from '../contract';

export const communityClient = createClient(communityContract, window.dela?.bridge);
export const communityAgent = createClient(agentContract, window.dela?.bridge);
