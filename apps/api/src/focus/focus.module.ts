import { Module } from '@nestjs/common';
import { PreferencesModule } from '../preferences/preferences.module';
import { FocusController } from './focus.controller';
import { FocusRepository } from './focus.repository';
import { FocusService } from './focus.service';

@Module({
  imports: [PreferencesModule],
  controllers: [FocusController],
  providers: [FocusService, FocusRepository],
})
export class FocusModule {}
