import './styles/main.css';
import { MatchController } from './game/MatchController';

async function bootstrap(): Promise<void> {
  const canvasContainer = document.getElementById('game-canvas-container');
  const uiRoot = document.getElementById('ui-root');

  if (!canvasContainer || !uiRoot) {
    throw new Error('Missing #game-canvas-container or #ui-root mount elements');
  }

  const controller = new MatchController(canvasContainer, uiRoot);
  await controller.init();
}

void bootstrap();
