import { personalTraining, type PersonalInput } from './training';

// Run only when a player opens the Coach. No Stockfish instance is created here.
self.onmessage = ({ data }: MessageEvent<PersonalInput>) => self.postMessage(personalTraining(data));
