import React from 'react';
import icon from '../assets/epoch-icon.svg';

// The app's mark, the same file as the browser tab icon
const AppIcon: React.FC<{ size?: number }> = ({ size = 28 }) => (
    <img src={icon} alt="" width={size} height={size} className="shrink-0" />
);

export default AppIcon;
