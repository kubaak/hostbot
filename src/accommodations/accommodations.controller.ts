import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { AccommodationsService } from './accommodations.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentHostId } from '../auth/decorators/current-host.decorator';
import { CreateAccommodationDto } from './dto/create-accommodation.dto';
import { UpdateAccommodationDto } from './dto/update-accommodation.dto';
import { AccommodationResponseDto } from './dto/accommodation-response.dto';
import { Types } from 'mongoose';

@ApiTags('accommodations')
@Controller('accommodations')
@UseGuards(JwtAuthGuard)
@ApiCookieAuth()
export class AccommodationsController {
  constructor(private readonly accommodationsService: AccommodationsService) {}

  @Post()
  @ApiOperation({ summary: 'Create a new accommodation' })
  @ApiCreatedResponse({
    description: 'Accommodation created successfully',
    type: AccommodationResponseDto,
  })
  @ApiBadRequestResponse({
    description: 'Invalid request body',
  })
  async create(
    @CurrentHostId() hostId: string,
    @Body() createDto: CreateAccommodationDto,
  ): Promise<AccommodationResponseDto> {
    return this.accommodationsService.create(hostId, createDto);
  }

  @Get()
  @ApiOperation({
    summary: 'Get all accommodations for the authenticated host',
  })
  @ApiOkResponse({
    description: 'List of active accommodations',
    type: [AccommodationResponseDto],
  })
  async findAll(
    @CurrentHostId() hostId: string,
  ): Promise<AccommodationResponseDto[]> {
    return this.accommodationsService.findAll(hostId);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get an accommodation by ID' })
  @ApiOkResponse({
    description: 'Accommodation details',
    type: AccommodationResponseDto,
  })
  @ApiNotFoundResponse({
    description: 'Accommodation not found',
  })
  @ApiBadRequestResponse({
    description: 'Invalid accommodation ID',
  })
  @ApiParam({
    name: 'id',
    description: 'Accommodation ID',
    example: '507f1f77bcf86cd799439011',
  })
  async findOne(
    @CurrentHostId() hostId: string,
    @Param('id') id: string,
  ): Promise<AccommodationResponseDto> {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException('Accommodation not found');
    }
    return this.accommodationsService.findOne(hostId, id);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update an accommodation' })
  @ApiOkResponse({
    description: 'Accommodation updated successfully',
    type: AccommodationResponseDto,
  })
  @ApiNotFoundResponse({
    description: 'Accommodation not found',
  })
  @ApiBadRequestResponse({
    description: 'Invalid request body or accommodation ID',
  })
  @ApiParam({
    name: 'id',
    description: 'Accommodation ID',
    example: '507f1f77bcf86cd799439011',
  })
  async update(
    @CurrentHostId() hostId: string,
    @Param('id') id: string,
    @Body() updateDto: UpdateAccommodationDto,
  ): Promise<AccommodationResponseDto> {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException('Accommodation not found');
    }
    return this.accommodationsService.update(hostId, id, updateDto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete an accommodation (soft delete)' })
  @ApiNoContentResponse({
    description: 'Accommodation deleted successfully',
  })
  @ApiNotFoundResponse({
    description: 'Accommodation not found',
  })
  @ApiBadRequestResponse({
    description: 'Invalid accommodation ID',
  })
  @ApiParam({
    name: 'id',
    description: 'Accommodation ID',
    example: '507f1f77bcf86cd799439011',
  })
  async remove(
    @CurrentHostId() hostId: string,
    @Param('id') id: string,
  ): Promise<void> {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException('Accommodation not found');
    }
    await this.accommodationsService.remove(hostId, id);
  }
}
