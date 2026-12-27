// Camera permission belongs to the browser/OS. Never retry a denial silently.
export function requestCamera(nav = navigator, doc = document, secure = isSecureContext, ideal = 960, fps = 60) {
  if (!secure || !nav.mediaDevices?.getUserMedia) {
    throw Object.assign(new Error('Camera requires HTTPS or localhost.'), {name:'CameraContextError'});
  }
  const policy = doc.permissionsPolicy || doc.featurePolicy;
  if (policy?.allowsFeature && !policy.allowsFeature('camera')) {
    throw Object.assign(new Error('The embedding page does not allow camera access.'), {name:'CameraPolicyError'});
  }
  // Called directly from the button; do not load the tracker before permission.
  // Phone: 30 fps keeps full exposure in a room; 60 fps darkens and noises the image, and the frame shakes.
  return nav.mediaDevices.getUserMedia({video:{facingMode:'user',width: { ideal: ideal }, height: { ideal: Math.round(ideal * 0.75) },frameRate:{ideal:fps,max:60}},audio:false});
}

export function cameraErrorMessage(error, phase = 'camera') {
  if (error.name === 'CameraPolicyError') return 'Cette page intégrée bloque la caméra. Ouvrez l’essayage directement dans le navigateur.';
  if (error.name === 'CameraContextError') return 'Ouvrez cette page sur localhost ou en HTTPS pour utiliser la caméra.';
  if (['NotAllowedError','PermissionDeniedError','SecurityError'].includes(error.name)) {
    return 'Accès caméra refusé. Dans les paramètres du site de votre navigateur, autorisez Caméra pour localhost. Si elle est déjà autorisée, vérifiez Réglages Système → Confidentialité et sécurité → Caméra → Arc. Rechargez cette page, puis cliquez sur « Porter la monture ».';
  }
  if (['NotFoundError','DevicesNotFoundError'].includes(error.name)) return 'Aucune caméra détectée. Branchez ou activez une caméra, puis réessayez.';
  if (['NotReadableError','TrackStartError'].includes(error.name)) return 'La caméra ne peut pas démarrer. Fermez les autres applications ou onglets qui l’utilisent, puis réessayez.';
  return (phase === 'tracker' ? 'Le suivi du visage n’a pas démarré. Réessayez. ' : 'La caméra n’a pas démarré. Réessayez. ') + (error.message || error.name);
}
