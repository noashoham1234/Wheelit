import { Body, Controller, Get, HttpCode, Param, Patch, Post, Put, Query } from '@nestjs/common';
import {
  createPlaceSchema,
  nameLabelsRequestSchema,
  patientNamesSchema,
  type NameLabelPatient,
  updatePlaceSchema,
  type PatientDetail,
  type PatientListItem,
  type PatientViews,
  type PlacesOverview,
} from '@galgalook/shared';
import type { z } from 'zod';
import { CurrentAuth, RequirePermission, type AuthContext } from '../auth/decorators.ts';
import { queryList } from '../common/query-list.ts';
import { ZodValidationPipe } from '../common/zod-validation.pipe.ts';
import { PatientsService } from './patients.service.ts';
import { PlacesService } from './places.service.ts';

/** Every logged-in role sees patients; physiotherapist and physio manager add, edit and move them. */
@Controller('patients')
export class PatientsController {
  constructor(private readonly patients: PatientsService) {}

  @Get()
  list(
    @Query('q') q?: string,
    @Query('department') departmentId?: string,
    @Query('status') status?: string,
    @Query('mine') mine?: string | string[],
  ): Promise<PatientListItem[]> {
    return this.patients.list({
      q,
      departmentId: departmentId || undefined,
      departmentIds: queryList(mine),
      status: status === 'inactive' || status === 'all' ? status : 'active',
    });
  }

  /** Data for patient name labels (printing needs labels.print). */
  @RequirePermission('labels.print')
  @Post('name-labels')
  @HttpCode(200)
  nameLabels(@Body(new ZodValidationPipe(nameLabelsRequestSchema)) body: z.output<typeof nameLabelsRequestSchema>): Promise<NameLabelPatient[]> {
    return this.patients.nameLabels(body.ids);
  }

  /** `view=1`: the patient page itself was opened – recorded for "מי צפה בדף" (6d). */
  @Get(':id')
  detail(@CurrentAuth() auth: AuthContext, @Param('id') id: string, @Query('view') view?: string): Promise<PatientDetail> {
    return this.patients.detail(id, view === '1' ? auth.userId : null);
  }

  /** "מי צפה בדף" (6d): only the physio manager (2026-12-23). */
  @RequirePermission('patients.views')
  @Get(':id/views')
  views(@Param('id') id: string): Promise<PatientViews> {
    return this.patients.views(id);
  }

  @RequirePermission('patients.edit')
  @Post()
  create(@CurrentAuth() auth: AuthContext, @Body() body: unknown): Promise<PatientListItem> {
    return this.patients.create(auth.userId, body);
  }

  /** Completes the name in the other language (name-label print screen). */
  @RequirePermission('patients.edit')
  @Patch(':id/names')
  updateNames(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(patientNamesSchema)) body: z.output<typeof patientNamesSchema>,
  ): Promise<PatientListItem> {
    return this.patients.updateNames(auth.userId, id, body);
  }

  /** Saves the patient form; a new department moves the patient and their chair. */
  @RequirePermission('patients.edit')
  @Put(':id')
  update(@CurrentAuth() auth: AuthContext, @Param('id') id: string, @Body() body: unknown): Promise<PatientListItem> {
    return this.patients.update(auth.userId, id, body);
  }
}

/** "מחלקות ומיקומים": everyone sees them; physiotherapist and physio manager change them. */
@Controller('places')
export class PlacesController {
  constructor(private readonly places: PlacesService) {}

  @Get()
  overview(): Promise<PlacesOverview> {
    return this.places.overview();
  }

  @RequirePermission('catalogs.edit')
  @Post('departments')
  createDepartment(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(createPlaceSchema)) body: z.output<typeof createPlaceSchema>,
  ): Promise<PlacesOverview> {
    return this.places.createDepartment(auth.userId, body.name, body.floor ?? null, body.color);
  }

  @RequirePermission('catalogs.edit')
  @Patch('departments/:id')
  updateDepartment(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updatePlaceSchema)) body: z.output<typeof updatePlaceSchema>,
  ): Promise<PlacesOverview> {
    return this.places.updateDepartment(auth.userId, id, body);
  }

  @RequirePermission('catalogs.edit')
  @Post('storage')
  createStorage(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(createPlaceSchema)) body: z.output<typeof createPlaceSchema>,
  ): Promise<PlacesOverview> {
    return this.places.createStorage(auth.userId, body.name, body.floor ?? null, body.color);
  }

  @RequirePermission('catalogs.edit')
  @Patch('storage/:id')
  updateStorage(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updatePlaceSchema)) body: z.output<typeof updatePlaceSchema>,
  ): Promise<PlacesOverview> {
    return this.places.updateStorage(auth.userId, id, body);
  }
}
