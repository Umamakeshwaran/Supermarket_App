import { registerRootComponent } from 'expo';
import './src/shareLocation'; // registers the delivery partner's location task, also when started in the background
import App from './App';

registerRootComponent(App);
