import {
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

export class UpdateTrunkDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(50)
  name?: string;

  @IsOptional()
  @IsString()
  password?: string;

  @IsOptional()
  @IsIn(['udp', 'tcp'])
  transport?: 'udp' | 'tcp';

  @IsOptional()
  @IsString()
  @Matches(/^[a-zA-Z0-9_.-]+(,[a-zA-Z0-9_.-]+)*$/, {
    message: 'Invalid codecs list',
  })
  codecs?: string;

  @IsOptional()
  @IsString()
  sip_server?: string;

  @IsOptional()
  @IsString()
  username?: string;

  @IsOptional()
  @IsString()
  caller_id_number?: string;

  @IsOptional()
  @IsString()
  caller_id_name?: string;

  @IsOptional()
  @IsIn(['peer', 'registration'])
  trunk_type?: 'peer' | 'registration';
}
